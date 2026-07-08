# UX Review — Fábrica de Gabarito (2026-07-08)

> Auditoria multi-agente: 28 agentes (mapa da tela real → 16 bugs **verificados
> adversarialmente** → 3 lentes de UX → pesquisa CVAT/Label Studio/Roboflow/Supervisely
> → crítico). Correções do crítico **já dobradas** abaixo. Análise, não implementação.

## 1. A raiz (o "pensei pouco em UX")

O app **inteiro ainda é o COMPARADOR** (teste de acurácia IA×gabarito) com a fábrica
parafusada por cima. Todo número do painel/cards/tela-do-tile vem de
`compare(gabarito_items, ia_items)` — um teste de laboratório. Só que na fábrica
**`ia_items` nunca é preenchido** (a pré-marca escreve `gabarito_items` com `status="ia"`).
Resultado estrutural e permanente: IA=0, Casados=0, **Faltando=todo o gabarito, Acerto=0%,
"sem extração IA"** — pra sempre. Por cima, o loop de revisão ("Corrigido → salva e pula
pro próximo") existe no código mas está **desconectado (código-morto)**. A tela **mede o
eixo que a fábrica não tem e esconde o único gesto que a fábrica precisa.**

## 2. Bugs (16 confirmados, todos sobreviveram à verificação)

| # | Sev | Bug |
|---|---|---|
| B1 | 🔴 | "Pré-marcar" não reflete na tela — lê `compare(gab, ia)`, ia vazio. **(o bug que você bateu)** |
| B2 | 🔴 | KPI invertido: marcar duto faz **FALTANDO subir** (100% travado). |
| B3 | 🔴 | 409 bloqueia **re-pré-marcar** um tile mal-detectado; sem limpar 1 tile (só apagar o dataset). |
| B6 | 🟠 | Loop "Corrigido → próximo" = **código morto** (`onCorrigido` nunca ligado). |
| B7 | 🟠 | Salvar não atualiza a tela; **Voltar sem salvar descarta em silêncio** (perda de trabalho). |
| B5 | 🟠 | Pré-marca só atualiza no fim — fica cego durante as 70 chamadas. |
| B4 | 🟠 | Erro do Gemini (quota/429/safety) vira **500 mudo**; fila engole sem motivo. |
| B8 | 🟠 | Pré-marca re-baixa todos os tiles de todos os datasets só pra pintar % que é sempre 0. |
| B9 | 🟠 | Sinal cross-tile do Gemini (`touches_tile_edge`) descartado → export deixa caixa partida na costura. |
| B10 | 🟡 | Salvar não promove `ia`→`confirmado` → "tile revisado" fica indistinguível de não-revisado. |
| B13 | 🟡 | Export usa fonte default ~10px → rótulo ilegível na planta full-res. |
| +4 | 🟡 | double-count no overlap (B11), resposta Gemini vazia = "sucesso" mudo (B12), `has_gabarito` hardcoded (B14). |

## 3. Redesenho (cortar / adicionar / manter)

**CORTAR do fluxo** (esconder atrás de modo "Testar IA", **não deletar**): os 6 KPIs de
acerto do topo · badges "sem extração IA" e "X/N com IA" · as 5 stats de comparador do
card · o campo "extração IA (JSON)" do import · o dashboard de comparação na tela do tile.
→ *É tudo o que te confundiu; medem um teste que a fábrica não roda.*

**ADICIONAR:**
- **Status por tile** (vazio / pré-marcado / revisado), derivado de `item.status` — **zero
  migração** (o sinal já existe, é ignorado).
- **Painel de produção** no topo (barra "Revisados X/N", "B pré-marcados", "A vazios") no
  lugar dos 6 KPIs falsos.
- **Religar o loop** "Salvar e próximo" (`onCorrigido` morto) → salva, pinta verde, abre o
  próximo pendente. Contador "Revisado X/N".
- **3 botões fixos** (Pré-marcar / Revisar pré-marcados / Exportar) — só realça o
  contextual. *(o crítico vetou o "botão mágico que muda de função" = complica.)*
- **Teclado**: `Ctrl+Enter` = salvar+próximo, `[`/`]` = tile ant/próx, `N` novo box, `Del`.
- **Cor do box POR STATUS dentro do editor** (sugestão-IA-não-checada vs confirmada) — *o
  crítico pegou: é o que ataca o gargalo real (ajustar ~350 boxes), não a navegação.*

**MANTER:** o Editor (competente: zoom/pan/undo/8-handles) · o corte + export com dedup ·
a idempotência da pré-marca · o comparador vivo atrás de um modo "Testar IA".

## 4. Ondas (ordem corrigida pelo crítico)

- **Onda 1 (mata o bug):** status por tile + painel de produção + cortar KPIs falsos + **a
  semântica de "revisado"** (promover `ia`→`confirmado` no Save). *O crítico: sem isso na
  Onda 1, o contador "Revisados" nasce zerado = mesmo sabor do bug do Patrick.*
- **Onda 2 (o coração):** loop "Salvar e próximo" + "Ver" abre o Editor direto (pula o
  dashboard) + **teclado + cor-do-box-por-status** (gargalo real) + dirty-guard no Voltar.
- **Onda 3 (robustez):** re-premark / limpar tile + erro Gemini legível + update
  incremental por-tile durante a fila.
- **Onda 4 (qualidade do export):** costura cross-tile (`touches_tile_edge`) + fonte
  TrueType + dedup do overlap no contador.

## 5. O que NÃO fazer (anti-inchaço)
Não renomear `CompareScreen`/rota `/comparador` agora (cosmético) · não deletar o comparador
(esconder) · não migrar banco na Onda 1 (status vem de `item.status`) · não criar 2º canvas ·
não reescrever upload/corte/export · sem KPI "bonito" novo. Vetados pelo crítico: botão
mágico, "Repeat Previous", "Aprovar em lote" ambíguo.

## 6. Decisões pro Patrick (travam o build)
1. **"Revisado" =** abrir o tile + Salvar já conta? Ou só conta se aprovar explícito? (define
   o contador e o loop; entra na Onda 1).
2. **Comparador:** esconder atrás de modo "Testar IA" (barato) ou aposentar de vez?
3. **"Importar tiles"** (pares PNG+JSON já cortados): algum fluxo real ainda usa? Se não,
   escondo a porta.
4. **Re-premark:** nova passada num tile sobrescreve ou acrescenta? bloqueia se já revisado?
