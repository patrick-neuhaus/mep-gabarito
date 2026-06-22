# SPEC — mep-gabarito (Wave 1 / MVP)

> Contrato técnico que o codex executa. Concreto e literal — valores exatos.
> Origem: `docs/PRD.md`. Convenções: `AGENTS.md`. Coordenada:
> `.claude/skills/bbox-coord-contract/SKILL.md`.

## Status
PLAN — aprovado o PRD. Aguarda GATE de execução (codex-delegate).

## Resumo
Single-page tool. Sobe 1 PNG + 1 JSON (output Gemini de bbox) → editor Konva
mostra a planta colorida com as caixas → usuário corrige (move/resize/add/delete,
edita campos, marca ambíguo, undo/redo) → "Fechar" persiste no Postgres e baixa
o JSON corrigido. Backend FastAPI + Postgres + observabilidade. Sem auth.

## Stack (versões alvo)
- Backend: Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2.0 (sync), psycopg 3,
  Alembic, uv. Obs: opentelemetry (auto-instr FastAPI), structlog,
  prometheus-fastapi-instrumentator.
- Frontend: Node 22, Vite 5, React 18+, TypeScript strict, Tailwind 3,
  @tanstack/react-query 5. Render do editor = HTML/CSS (div-sobre-img + %),
  NÃO Konva. Zoom/pan via `src/hooks/use-image-zoom-pan.ts` (reaproveitado do
  supply-mep-v2). Drag/resize das caixas = mão-na-massa (delta do mouse ÷ zoom).
- DB: Postgres 16. Infra: docker-compose.

## Repo layout
Ver `AGENTS.md §Estrutura`. Dois apps: `backend/`, `frontend/`. Compose na raiz.

## Tipo canônico: Item
Idêntico no back (Pydantic) e front (TS). Coordenada normalizada 0-1000.

```
Item {
  id: string                 // uuid gerado no client
  text: string               // "I-25x25", "o15"
  type: "rectangular" | "circular"
  cor: string | null         // "blue" | "red" | "orange" | "green" | ... | null
  categoria: string | null   // "novo" | "demolir" | ... | null
  ambiguous: boolean
  status: "ia" | "confirmado" | "corrigido" | "novo"
  bbox_2d: [number, number, number, number]   // [yMin, xMin, yMax, xMax], 0-1000
}
```

## Módulo de coordenada (`coords` — espelhado nos 2 lados)
Implementa exatamente o `bbox-coord-contract` SKILL.

Backend `backend/app/coords.py`:
```
def norm_to_px(bbox, w, h) -> tuple[float,float,float,float]   # (x0,y0,x1,y1)
def px_to_norm(x0,y0,x1,y1, w, h) -> list[float]               # [yMin,xMin,yMax,xMax], round(3), clamp 0..1000
def parse_items(data) -> tuple[list[Item], list[dict]]         # (items_validos, ignorados)
```
Frontend `frontend/src/lib/coords.ts` + `frontend/src/lib/parse.ts`: mesmas
assinaturas/semântica. Golden cases do SKILL viram teste nos dois lados (gate).

## Banco (Postgres) — migration aditiva Alembic
```sql
create table gabaritos (
  id            uuid primary key default gen_random_uuid(),  -- pg16 core
  image_name    text not null,
  image_width   int  not null,
  image_height  int  not null,
  model_id      text,
  source_items  jsonb not null,   -- itens originais da IA
  edited_items  jsonb not null,   -- itens corrigidos (o gabarito)
  status        text not null default 'fechado',
  created_at    timestamptz not null default now(),
  closed_at     timestamptz default now()
);
```
Imagem NÃO é persistida na Wave 1 (reabrir é Wave 2).

## API (Wave 1)
Base `/`. JSON. Sem auth.

### `GET /health`
→ `200 {"status":"ok"}`

### `POST /gabaritos`
Request:
```
{
  "image_name": "Pedaço Amazon 14P.png",
  "image_width": 1900,
  "image_height": 839,
  "model_id": "gemini-3.5-flash",        // ou null
  "source_items": [Item, ...],
  "edited_items": [Item, ...]
}
```
Validação: cada item com `text` não-vazio, `bbox_2d` válido (4 números, 0-1000,
yMax>yMin, xMax>xMin). Falha → `422` com lista dos itens problemáticos.
Sucesso → `201 {"id": "<uuid>"}`. Persiste linha; incrementa `gabaritos_closed_total`.

### `GET /metrics`
Prometheus (via instrumentator) + métricas custom: `gabaritos_closed_total`
(counter), `gabarito_items` (histogram, qtd de itens por gabarito).

## Export JSON (download no fechar)
Mesmo shape do output da IA, drop-in comparável:
```
{
  "image": "<image_name>",
  "image_width": <int>,
  "image_height": <int>,
  "model_id": <string|null>,
  "count": <len(edited_items)>,
  "closed_at": "<iso8601>",
  "result": [ Item, ... ]   // edited_items
}
```
Nome do arquivo: `<image_name sem extensão>_gabarito.json`.

## Frontend

### Telas
1. **Upload** (`features/upload/`): 2 inputs (PNG, JSON). Ao subir PNG: lê via
   `Image`/`createImageBitmap` → `width/height` reais. Ao subir JSON:
   `parse.ts` → itens + ignorados. Estados: empty / loading / error (JSON inválido,
   PNG não abre, 0 itens válidos) / success → navega pro Editor. Mostra lista de
   ignorados se houver.
2. **Editor** (`features/editor/`): layout = canvas (esq, maior) + painel de
   propriedades (dir) + toolbar (topo).

### Estado do editor (`useReducer` + history)
```
EditorState {
  image: { name, width, height, src }      // src = object URL do PNG
  items: Item[]
  selectedId: string | null
  view: { zoom: number, panX: number, panY: number }
  bg: "gray" | "color" | "faded"           // default "gray" (switch liga a cor)
  colorScheme: "duct" | "category" | "mono"// default "duct"
  addMode: boolean
}
history: { past: Item[][], future: Item[][] }   // undo/redo só do array items
```
Ações: SELECT, MOVE, RESIZE, ADD, DELETE, EDIT_FIELD, TOGGLE_AMBIGUOUS,
SET_STATUS, UNDO, REDO, SET_VIEW, SET_BG, SET_SCHEME, TOGGLE_ADD.
Regra: qualquer mutação de `items` empilha snapshot em `past` e limpa `future`.
Editar bbox/campo de item vindo da IA → `status` vira `corrigido`.

### Canvas (HTML/CSS — padrão reaproveitado do supply-mep)
- `<img>` do PNG dentro de um container transformado por zoom/pan
  (`use-image-zoom-pan.ts`, `transform: translate()+scale()`, `transformOrigin:0 0`).
- **Fundo (cinza default + switch de cor):** o `<img>` recebe `filter: grayscale(1)`
  por padrão (marcação salta). Um switch liga/desliga o filtro (cinza ↔ cor) pra
  conferir a cor real do duto. As caixas ficam numa camada SEMPRE por cima do img
  → nunca somem. (`bg`: `gray` default | `color`.) `faded` opcional = `opacity`/
  overlay branco no img.
- Cada item = `<div>`/`<button>` absoluto posicionado em **%**: `left=xMin/10`,
  `top=yMin/10`, `width=(xMax-xMin)/10`, `height=(yMax-yMin)/10` (0-1000 → 0-100%).
  Borda colorida + label. `type:"circular"` edita via retângulo (a forma é label).
- Selecionado: ring alto-contraste + **8 alças** de resize (cantos+lados).
- **Editar (mão-na-massa, ÷ zoom):** drag no corpo = mover; drag numa alça = resize.
  Converter delta de mouse (screen px) → imagem px dividindo pelo `zoom`, depois px
  → normalizado via `coords.ts` (`pxToNorm`). Estado canônico = normalizado.
- Cor da caixa: `duct` (mapa de `cor`) default | `category` (mapa de `categoria`)
  | `mono`. Selecionada sempre alto-contraste.
- **Zoom**: wheel+ctrl/meta ancorado no cursor. **Pan**: botão-meio ou alt+arrasta
  (do hook). Obrigatórios (caixa ~12px).
- add-mode: arrastar no vazio cria caixa nova → Item (`status:"novo"`,
  `type:"rectangular"`, `cor:null`).

### Painel de propriedades
Campos do item selecionado: `text` (input), `type` (select rect/circ), `cor`
(select + livre), `categoria` (select + livre), `ambiguous` (checkbox → moldura
amarela + `?`), `status` (badge, editável). Botão deletar.

**Editor numérico de bbox** (padrão adotado do v1 `BboxNumericEditor`, NÃO copiar
o código — refazer limpo): 4 inputs `yMin/xMin/yMax/xMax` (ou X/Y/W/H) em unidade
**normalizada 0-1000**, com step/clamp, commit no blur/Enter, Escape restaura.
Resolve resize/posição precisos por teclado sem depender do drag (caixa ø15 ~12px).
Drag/alças = ajuste grosso; inputs numéricos = ajuste fino. Os dois editam o mesmo
`bbox_2d` canônico.

### Fechar
Valida itens → `POST /gabaritos` (TanStack mutation; `source_items` = itens
originais do parse, `edited_items` = estado atual) → on success: baixa o JSON
(§Export) + toast. Erro de POST: toast + mantém edição (re-tenta).

## docker-compose (raiz)
```
services:
  db:   image postgres:16; volume; POSTGRES_DB/USER/PASSWORD; healthcheck.
  api:  build ./backend; depends_on db (healthy); env DATABASE_URL, OTEL_*; porta 8000;
        no start: roda alembic upgrade head, depois uvicorn.
  web:  build ./frontend (multi-stage: build Vite -> nginx); serve estático +
        proxy /api -> api:8000; porta 8080.
```
`docker compose up` = app inteiro. Sem passo manual extra (aceite PRD §10).

## Sequência de build (slices pro codex)
Cada slice = 1 worker `builder`; reviewer após PRs; validator no fim.

- **S0 — scaffold:** layout do repo, compose (db+api+web sobe), FastAPI `/health`,
  app Vite vazio, Dockerfiles. Aceite: `docker compose up` → `/health` 200 + web carrega.
- **S1 — coords (gate):** `coords.py` + `coords.ts` + `parse` + **golden tests nos
  2 lados**. Aceite: testes verdes, round-trip ±0.5. **Bloqueia S2+ até verde.**
- **S2 — backend persist:** models, schemas, Alembic, `POST /gabaritos`, `/metrics`,
  OTel+structlog. Aceite: `pytest` POST verde, migration aplica, `/metrics` ok.
- **S3 — front upload:** tela Upload + parse + validação + ignorados.
- **S4 — front render:** canvas Konva (imagem + caixas + esquema de cor + zoom/pan
  + bg toggle). Aceite: imagem Amazon → 39 caixas alinhadas.
- **S5 — front edit:** seleção, painel, move, resize, add, delete, ambíguo, undo/redo.
- **S6 — front fechar:** validação + POST + download JSON.
- **R/V:** reviewer (Trident) entre slices; validator (`compose up` + smoke) no fim.

Ordem de merge: S0 → S1 → S2 → S3 → S4 → S5 → S6. S1 é gate duro.

## Critérios de aceite
Ver `docs/PRD.md §10`. Resumo dos P0: golden coords verdes; 39 caixas alinhadas
na imagem real; fundo abre colorido; fechar persiste + baixa JSON; `compose up`
sobe tudo.

## Pontos de atenção pro builder
- **Ordem `[yMin, xMin, yMax, xMax]`** — NÃO `[x,y,x,y]`. Parece ok em imagem
  quadrada e quebra em 1900×839. Já confirmado contra o desenho.
- **Ler W/H reais do PNG** no upload. Não hardcodar 1900×839.
- **Arredondar só no px→norm (export).** Arredondar no meio acumula drift.
- **Parser tolerante:** o JSON sem legenda (`gemini-dutos-test/3.5-flash.json`) não
  tem `cor` — entra `cor=null`, não quebra.
- **Caixas minúsculas (ø15 ~12px):** Transformer com anchors + min size; zoom é o
  que torna editável. Não tem como editar sem zoom.
- **Fundo default colorido.** Cinza só no toggle (perde referência de cor do duto).
- **`api` roda `alembic upgrade head` no boot** antes do uvicorn.
- **`web` faz proxy `/api` → `api:8000`** (nginx) pra não ter CORS no MVP.
- Amostras de teste reais: `C:\Users\Patrick Neuhaus\Downloads\Pedaço Amazon 14P.png`
  + `Downloads\gemini-dutos-test-r2-legenda\3.5-flash.json` (com legenda) e
  `Downloads\gemini-dutos-test\3.5-flash.json` (sem legenda).
```
