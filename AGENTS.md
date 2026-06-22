# AGENTS.md — mep-gabarito

> Convenções pra agentes de IA (codex workers + Claude tech lead) neste repo.
> Ferramenta interna, single-user. Editor visual de bbox sobre planta MEP →
> corrige → fecha como gabarito. Escopo e decisões: `docs/PRD.md`, `docs/SPEC.md`.

## Stack (fixa)

- **Backend:** Python 3.12 + FastAPI + Pydantic v2 + SQLAlchemy 2.0 (sync) +
  psycopg 3 + Alembic. Deps via `uv`.
- **DB:** Postgres 16.
- **Frontend:** Vite + React + TypeScript (strict) + Tailwind + @tanstack/react-query.
  Render do editor = HTML/CSS (div-sobre-`<img>` em %, NÃO Konva), zoom/pan via
  `src/hooks/use-image-zoom-pan.ts` (reaproveitado do supply-mep-v2), drag/resize
  mão-na-massa (delta ÷ zoom). Estado via `useReducer` + history stack (undo/redo).
  Sem zustand/redux, sem Konva (YAGNI single-screen).
- **Observabilidade:** OpenTelemetry (auto-instrumentation FastAPI) + structlog
  (log JSON) + `prometheus-fastapi-instrumentator` (`/metrics`).
- **Infra:** docker-compose (`db` + `api` + `web`). `docker compose up` sobe tudo.

## Estrutura

```
mep-gabarito/
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI app + rotas + observabilidade
│   │   ├── db.py              # engine + session
│   │   ├── models.py          # SQLAlchemy: gabaritos
│   │   ├── schemas.py         # Pydantic: Item, GabaritoIn/Out
│   │   ├── coords.py          # contrato de coordenada (norm<->px, parse)
│   │   └── config.py          # settings (env)
│   ├── alembic/               # migrations
│   ├── tests/                 # pytest (golden coords, POST)
│   ├── pyproject.toml
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── main.tsx, App.tsx
│   │   ├── lib/coords.ts      # MESMO contrato, espelhado em TS
│   │   ├── lib/parse.ts       # parser tolerante do JSON da IA
│   │   ├── api/gabaritos.ts   # TanStack Query client
│   │   ├── features/upload/   # tela Upload
│   │   └── features/editor/   # canvas Konva, painel, reducer, toolbar
│   ├── package.json
│   └── Dockerfile
├── .claude/
│   ├── skills/bbox-coord-contract/SKILL.md
│   └── agents/{mep-backend,mep-frontend,mep-qa}.md
├── docs/{PRD,SPEC,ROADMAP}.md
└── docker-compose.yml
```

## Regras duras (lite)

- **R1. Contrato de coordenada é lei.** Tudo que lê/edita/persiste/exporta bbox
  obedece `.claude/skills/bbox-coord-contract/SKILL.md`. `backend/app/coords.py`
  e `frontend/src/lib/coords.ts` têm que dar o MESMO resultado (golden test nos
  dois lados). Drift aqui = bug P0.
- **R2. Coordenada canônica = normalizado 0-1000 `[yMin,xMin,yMax,xMax]`.** px só
  dentro do editor; converte na borda; arredonda só no export.
- **R3. Parser de entrada tolerante.** Schema variável da IA (com/sem `cor`) não
  pode quebrar. Item inválido vai pra lista de ignorados visível, não some.
- **R4. Fundo do editor abre em cinza** (`filter: grayscale(1)` no `<img>`, a
  marcação salta) com um **switch pra cor** (conferir a cor real do duto). As
  caixas ficam numa camada sempre por cima → nunca somem ao trocar fundo.
- **R5. Fechar = persiste no Postgres E baixa JSON** no schema do output da IA.
- **R6. Migrations aditivas** via Alembic. Sem drop fora de janela explícita.
- **R7. Observabilidade não é opcional.** Toda rota tem trace + log estruturado;
  `/metrics` expõe contador de gabaritos fechados.
- **R8. Antes de concluir:** `pytest` (back) + `pnpm typecheck && pnpm build`
  (front) + smoke com `Pedaço Amazon 14P.png` + `3.5-flash.json`.

## NÃO construir (Wave 1)

Auth, galeria/multi-imagem, reabrir gabarito, rodar Gemini no app, export XLSX,
% acerto, mobile. Tudo isso é roadmap (`docs/ROADMAP.md`).

## Delegação (fase DO)

Claude = tech lead orquestrador; codex = builders/reviewers/validators (skill
`tools/codex-delegate` do supply-mep como referência de processo). Trident
obrigatório por worker antes de PR. Nada spawna sem aprovação do Patrick.
