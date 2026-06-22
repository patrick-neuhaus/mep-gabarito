# Roadmap pós-MVP — MEP Gabarito

> Tudo que ficou **fora da Wave 1** de propósito. Cada wave é testável sozinha. Veio do discovery — não é lista genérica de "nice to have".

## Wave 2 — Persistência usável (galeria + reabrir)

Habilitada porque a Wave 1 já persiste o gabarito no Postgres.

- **Persistir a imagem** (bytea ou volume por hash) — pré-requisito pra reabrir.
- **Galeria:** lista de gabaritos com `status` (pendente / fechado), thumbnail, data.
- **Reabrir** um gabarito salvo pra continuar/corrigir.
- **Versões:** histórico de fechamentos do mesmo gabarito (comparar/desfazer entre sessões).
- Endpoints: `GET /gabaritos`, `GET /gabaritos/:id`, `PATCH /gabaritos/:id`.

## Wave 3 — Fechar o loop com a IA

- **Rodar o Gemini dentro do app:** sobe só o PNG → app chama o provider → gera bbox → cai direto no editor. Reusa a lógica Python existente.
- **Importar obra inteira:** vários PNG/JSON de uma obra, navegação entre imagens.
- **Export XLSX** no formato próximo do gabarito atual da Athie.
- **Comparação IA × gabarito:** % de acerto por imagem/obra, por prompt/modelo (benchmark 3.5-flash × 3.1-lite × ...). Fecha o propósito de validação.

## Wave 4 — Escala / polimento (se virar mais que ferramenta solo)

- Auth (se Hygor/Jonas entrarem).
- Telemetria de front (eventos de edição, RUM).
- Grafana/LGTM completo (hoje só `/metrics` + logs + traces).
- Atalhos de teclado avançados, multi-seleção, alinhamento/snap.

## Suposições pendentes (validar antes de avançar)

| Suposição | Tipo | Evidência | Quando testar |
|---|---|---|---|
| react-konva aguenta imagem grande + dezenas de bboxes + zoom sem travar | Feasibility | Konva é consagrado pra isso | smoke da Wave 1 com a imagem Amazon |
| Round-trip de coordenada não introduz drift perceptível | Feasibility | controlável com módulo único + golden test | Wave 1, passo 2 |
| Editor é de fato mais rápido que o overlay estático | Desirability | desejo explícito do Patrick | após Wave 1, medir NSM |
| Schema do output da IA é estável o bastante pro parser tolerante | Feasibility | 2 amostras já variaram (com/sem `cor`) → parser já tolera | contínuo |

## Riscos mapeados (pre-mortem)

- **Drift de coordenada** → gabarito desalinhado, pior que o script. *Mitigação:* módulo único de conversão + golden tests (Wave 1, passo 2, antes da UI).
- **Caixa minúscula (ø15 ~12px)** → impossível arrastar. *Mitigação:* zoom/pan obrigatório no MVP.
- **Forçar fundo cinza** → perde referência de cor do duto. *Mitigação:* default colorido, fade é toggle.
- **JSON de entrada variável** → quebra no parse. *Mitigação:* parser tolerante + lista de ignorados visível.

## Decisões registradas no PLAN

- Single-user, sem auth (Patrick solo).
- Stack: FastAPI + React/Konva + Postgres + OTel. Python pela integração de imagem/Gemini.
- Entrada Wave 1 = upload manual 1 PNG + 1 JSON.
- Fechar = **persiste no Postgres + baixa JSON** (resolve o "Postgres sem o que guardar").
- Coordenada canônica = normalizado 0-1000 `[yMin,xMin,yMax,xMax]` (compatível com supply-mep e com o output do Gemini).
