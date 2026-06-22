# PRD — MEP Gabarito (editor visual de bbox)

> **Status:** PLAN (PDCA). Aprovado para build após GATE do Patrick.
> **Resumo em 1 frase:** ferramenta interna de 1 usuário pra abrir uma planta MEP + o output bbox do Gemini, **corrigir as caixas visualmente** e **fechar como gabarito** (persiste no Postgres + baixa JSON).
> **Idioma:** PT-BR. Output AI-first (pra ferramenta de código executar, não pra leitura bonita).

---

## 1. Problema

Hoje, pra conferir a extração da IA, o Patrick gera um overlay **estático** (script Python `overlay-bbox.py`) e compara na mão contra a planta. Não dá pra **corrigir** as caixas erradas nem **salvar uma versão-verdade**. Resultado: montar um gabarito confiável é lento e manual, o que trava a validação de prompt/modelo.

**Declaração:** Nós observamos que a validação da extração da IA depende de um overlay estático faz com que o Patrick sofra com não conseguir corrigir/salvar o que vê, o que causa gabarito lento, manual e não reaproveitável.

## 2. Persona (única)

| Persona | Papel | O que faz | Problema principal |
|---|---|---|---|
| **Patrick** | Tech lead / operador do test-lab | Roda o Gemini sobre crops de planta, confere o bbox extraído, quer gerar gabarito | Overlay é só leitura; corrigir e salvar exige trabalho manual fora da ferramenta |

Single-user. **Sem auth, sem multi-tenant.**

## 3. Hipótese & métrica

- **Hipótese:** acreditamos que um editor visual de bbox sobre a planta deixa o Patrick corrigir e fechar gabaritos muito mais rápido que o overlay estático.
- **North Star Metric:** tempo médio pra fechar o gabarito de 1 imagem (menor = melhor).
- **Saberemos quando:** fechar uma imagem inteira sem reabrir o script Python, em poucos minutos.

## 4. Stack (decidida)

| Camada | Escolha |
|---|---|
| Front | Vite + React + TypeScript + **react-konva** (canvas bbox) + Tailwind + TanStack Query |
| Back | **Python + FastAPI** + Pydantic |
| DB | **Postgres** + SQLAlchemy 2.0 + Alembic |
| Observabilidade | OpenTelemetry (traces) + structlog (log JSON) + endpoint `/metrics` (Prometheus client) |
| Infra | docker-compose (`api` + `db` + `web`). Repo: `/backend` + `/frontend` + `docker-compose.yml` |

Backend em Python (não Node) porque a lógica de imagem/Gemini já é Python e o Patrick pediu integração Python fácil. Grafana/LGTM completo fica fora do MVP (ver roadmap).

## 5. Contrato de dados

### 5.1 Item canônico (interno + export)

Coordenadas **sempre normalizadas 0-1000** no formato Gemini `[yMin, xMin, yMax, xMax]` (mesmo convênio do repo supply-mep, `extraction_tag_pass1.ts:411`). O editor trabalha em px e converte só na borda (load/save).

```
Item {
  id: string            // gerado no client (uuid)
  text: string          // ex "I-25x25" | "o15"
  type: "rectangular" | "circular"
  cor: string | null    // "blue" | "red" | "orange" | "green" | ... (null se input sem legenda)
  categoria: string | null  // "novo" | "demolir" | ... (null se ausente)
  ambiguous: boolean
  status: "ia" | "confirmado" | "corrigido" | "novo"  // proveniência da edição
  bbox_2d: [number, number, number, number]  // [yMin, xMin, yMax, xMax], 0-1000
}
```

`status`: `ia` = veio da IA intacto; `confirmado` = revisado sem mudar; `corrigido` = bbox/campos alterados; `novo` = criado manualmente. Campo aditivo — não quebra comparação com o output da IA.

### 5.2 Parser de entrada (tolerante)

- Aceita `{result:[...]}`, `{items:[...]}`, `{segments:[...]}` ou array cru.
- bbox de qualquer chave: `bbox_2d` | `box_2d` | `tag_bbox_2d` | `duct_bbox_2d` | `bbox`.
- Campos ausentes (`cor`, `categoria`, `ambiguous`) → `null`/`false`. Nunca quebra.
- Valida: 4 números, 0 ≤ v ≤ 1000, yMax>yMin, xMax>xMin. Item inválido entra numa lista de "ignorados" mostrada ao usuário (não some calado).

### 5.3 Tabela Postgres (mínimo Wave 1)

```
gabaritos (
  id            uuid primary key default gen_random_uuid(),
  image_name    text not null,
  image_width   int not null,        -- px reais do PNG
  image_height  int not null,
  model_id      text,                -- ex "gemini-3.5-flash" (do JSON, se houver)
  source_items  jsonb not null,      -- itens originais da IA (auditoria)
  edited_items  jsonb not null,      -- itens corrigidos (o gabarito)
  status        text not null default 'fechado',
  created_at    timestamptz not null default now(),
  closed_at     timestamptz
)
```

Imagem **não** é persistida na Wave 1 (reabrir é Wave 2). Migration aditiva via Alembic.

### 5.4 Export JSON (download no fechar)

Mesmo shape do output da IA, pra ser drop-in comparável:

```
{
  "image": "<nome do png>",
  "image_width": <int>, "image_height": <int>,
  "count": <int>,
  "closed_at": "<iso>",
  "result": [ <Item canônico>, ... ]
}
```

## 6. Fluxos (Wave 1)

### Fluxo 1 — Carregar (tela Upload)
- **Trigger:** abre o app.
- **Ação:** sobe 1 PNG + 1 JSON (dois dropzones / file inputs).
- **Resultado:** parseia, lê dims reais do PNG, valida JSON → vai pro Editor.
- **Estados:**
  - *empty:* dois dropzones vazios + instrução.
  - *loading:* "validando…" enquanto parseia.
  - *error:* JSON inválido, PNG não abre, ou 0 itens válidos → mensagem clara + itens ignorados listados.
  - *success:* ambos OK → navega pro Editor.

### Fluxo 2 — Editar (tela Editor)
- **Trigger:** chega do Upload com imagem + itens.
- **Layout:** canvas grande (planta + caixas) à esquerda; painel de propriedades do item selecionado à direita; toolbar no topo (zoom, toggle fundo, toggle esquema de cor, add-mode, fechar).
- **Comportamentos explícitos:**
  - Quando **clica numa caixa** → seleciona, mostra alças de resize + painel com `text`, `type`, `cor`, `categoria`, `ambiguous`, `status`.
  - Quando **arrasta o corpo** da caixa → move (px). Quando arrasta **uma alça** → redimensiona.
  - Quando está em **add-mode e arrasta no vazio** → cria caixa nova (`status="novo"`, `type` default rectangular).
  - Quando **Delete/Backspace** com caixa selecionada → remove (com undo).
  - Quando **edita campo** no painel → atualiza o item ao vivo; se mudou bbox/campos vindos da IA, `status` vira `corrigido`.
  - Quando **marca ambíguo** → moldura amarela + `?` no label.
  - Quando **Ctrl+Z / Ctrl+Y** → desfaz/refaz última ação (histórico básico em memória).
  - **Zoom:** scroll = zoom no cursor. **Pan:** espaço+arrasta ou botão de mão. (Obrigatório — caixas de ~12px são inalcançáveis sem zoom.)
  - **Toggle fundo:** `colorido` (default — preserva referência visual de cor do duto) / `desbotado` / `cinza`. **Nunca** força cinza.
  - **Toggle esquema de cor da caixa:** `por cor do duto` (default) / `por categoria` / `monocromático`. Caixa **selecionada** sempre alto-contraste, pra não se confundir com o desenho.
- **Estados:** *loading* (montando canvas) · *filled* (editando) · *error* (falha ao fechar/salvar) · *success* (fechado).

### Fluxo 3 — Fechar gabarito
- **Trigger:** botão "Fechar gabarito".
- **Validação:** todo item tem `text` não-vazio e bbox válido; senão bloqueia e aponta os itens.
- **Ação:** `POST /gabaritos` (persiste `source_items` + `edited_items` + meta) → ao confirmar, **baixa o JSON** no formato §5.4.
- **Resultado:** toast de sucesso + arquivo baixado.
- **Estados:** *loading* (salvando) · *error* (POST falhou → permite re-tentar, não perde edição) · *success* (salvo + baixado).

## 7. Observabilidade (proporcional)

- **Logs:** structlog em JSON (request id, evento, duração).
- **Traces:** OpenTelemetry no FastAPI (span por request; span no parse e no persist).
- **Métricas:** `/metrics` Prometheus — contador de gabaritos fechados, histograma de itens por gabarito, latência de `POST /gabaritos`.
- **Front:** loga no console estruturado erros de parse/coordenada. (Telemetria de front fica pro roadmap.)

## 8. NÃO construa no MVP (exclusões + motivo)

| Excluído | Motivo |
|---|---|
| Auth / login | Single-user local |
| Galeria / multi-imagem / status pendente | Wave 2 |
| Reabrir gabarito salvo / versões | Wave 2 (por isso imagem não é persistida ainda) |
| Rodar o Gemini dentro do app | Wave 3 (entrada é upload manual) |
| Export XLSX | Wave 3 |
| Cálculo de % acerto / comparação IA×gabarito | Wave 3 |
| Mobile / responsivo | Ferramenta de precisão desktop |
| Edição colaborativa / real-time | Fora de escopo |

## 9. Sequência de build sugerida (pra fase DO)

1. **Scaffold:** docker-compose (postgres), backend FastAPI (`/health`, OTel, structlog), frontend Vite+React+Tailwind. Sobe com `docker compose up`.
2. **Módulo de coordenadas** (compartilhado em contrato): normalizado 0-1000 `[yMin,xMin,yMax,xMax]` ↔ px display. **Golden tests** dos dois lados antes de qualquer UI.
3. **Backend:** modelo SQLAlchemy + migration Alembic; `POST /gabaritos`; `/metrics`.
4. **Front — Upload:** dropzones, parser tolerante (§5.2), validação, navegação.
5. **Front — Canvas Konva:** render imagem + caixas, esquema de cor, zoom/pan, toggle fundo.
6. **Front — Seleção + painel** de propriedades (editar campos).
7. **Front — Edição geométrica:** move, resize, add-mode, delete, ambíguo, undo/redo.
8. **Front — Fechar:** validação → `POST` → download JSON.
9. **Observabilidade ponta-a-ponta** + smoke (1 imagem real: `Pedaço Amazon 14P` + `3.5-flash.json`).

## 10. Critérios de aceite (Wave 1)

- [ ] `docker compose up` sobe api+db+web sem passo manual extra.
- [ ] Upload de `Pedaço Amazon 14P.png` + `3.5-flash.json` renderiza as 39 caixas alinhadas (validado contra o overlay estático).
- [ ] Move/resize/add/delete/edit-campos/ambíguo funcionam e refletem no item.
- [ ] Zoom/pan permitem editar uma caixa ø15 (~12px) com conforto.
- [ ] Fundo abre **colorido** por default; toggle pra desbotado/cinza existe.
- [ ] Fechar persiste no Postgres E baixa JSON no schema §5.4.
- [ ] Round-trip de coordenada sem drift (golden test verde; reexportar sem editar reproduz o input dentro de tolerância de arredondamento).
- [ ] `/metrics` expõe contador de gabaritos fechados.
```
