# mep-gabarito

Fábrica de gabarito de dutos MEP: sobe a planta (PNG) + a legenda, corta em tiles, a IA
pré-marca os dutos, você revisa tile a tile e exporta uma imagem única de conferência.

## Stack

- **Backend:** FastAPI + SQLAlchemy + Alembic + Postgres (psycopg) + Pillow + google-genai.
  Deps via `uv`. Python 3.12.
- **Frontend:** Vite + React + TypeScript + Tailwind. Deps via `pnpm`. Node 22.
- **Banco:** Postgres 16 (Docker).

## Subir com Docker (mais simples)

Requisito: Docker.

```
docker compose up --build
```

Sobe banco + api + web. A migração do banco roda sozinha no start. Abra **http://localhost:8080**.

> Para usar o botão "Pré-marcar com IA" nesse modo, passe a chave do Gemini ao serviço `api`
> (ver [Configuração](#configuração)). Sem ela, todo o resto funciona.

## Subir em modo desenvolvimento (para mexer no código)

Requisitos: Docker (só para o banco), Python 3.12 + [uv](https://docs.astral.sh/uv/), Node 22 + pnpm.

**1. Banco**

```
docker compose up -d db
```

**2. Backend** (na pasta `backend/`)

```
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --port 7470
```

**3. Frontend** (na pasta `frontend/`)

```
pnpm install
pnpm dev
```

Abra **http://localhost:5181**. O front já faz proxy de `/api` para o backend em `:7470`.

## Configuração

O backend lê `backend/.env` (fora do git — **nunca commitar**):

```
DATABASE_URL=postgresql+psycopg://gabarito:gabarito@localhost:5432/gabarito  # opcional (é o default)
GEMINI_API_KEY=<sua_chave>       # opcional; só para "Pré-marcar com IA"
GEMINI_MODEL=gemini-3.5-flash    # opcional (default)
```

Sem `GEMINI_API_KEY` o app funciona inteiro — menos o botão de pré-marcar com IA.

## Como usar

1. Suba a planta (PNG) + a legenda (`.json`; template em `docs/f4-gemini/legend-template.json`).
2. Escolha **Lado** e **Overlap** → o app corta em tiles.
3. (opcional) **Pré-marcar com IA**.
4. Revise tile a tile no editor. Atalhos: `Ctrl+Enter` aprova e vai para o próximo · `[` `]`
   navega entre tiles · `N` novo box · `Del` apaga.
5. **Exportar planta** → baixa o PNG de conferência.

## Testes e build

```
cd backend  && uv run pytest
cd frontend && pnpm build && pnpm test
```

## Portas

| serviço  | dev  | docker compose |
|----------|------|----------------|
| frontend | 5181 | 8080           |
| backend  | 7470 | 8000           |
| banco    | 5432 | 5432           |

## Estrutura

- `backend/` — API FastAPI, migrations Alembic, testes.
- `frontend/` — app React/Vite.
- `docs/` — PRD, SPEC e o material de prompt/legenda do Gemini.
- `docker-compose.yml` — banco + api + web.
