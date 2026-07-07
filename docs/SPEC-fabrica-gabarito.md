# SPEC — Fábrica de Gabarito (técnico)

> Sai da §7/§8 do `docs/PRD-fabrica-gabarito.md`. Build no estilo **ponytail**
> (`Github/dev-senior`): o mínimo que funciona — escada YAGNI → stdlib → nativo → dep
> instalada → uma linha → só então código mínimo. Sem abstração não pedida, menor diff,
> marca simplificação com `ponytail:`, deixa **1 check runnable** por lógica não-trivial,
> **nunca** corta validação de fronteira / erro / segurança. Lane: **codex**.
>
> **NÃO usa o `docs/SPEC.md` antigo (drifted).** Endurecido por red-team adversarial
> (2026-07-07): 10 correções C1–C10 já integradas abaixo.

---

## 0. Princípio (ponytail)

Reusa tudo que já existe e só adiciona o que falta:

- **Back:** FastAPI + SQLAlchemy 2.0 + Alembic + Postgres; tabelas `datasets`, `tiles`,
  `gabaritos`; `app/coords.py` (contrato de coord: `norm_to_px`/`px_to_norm`); endpoint
  `PATCH .../gabarito`.
- **Front:** Vite/React/TS; `Editor` + contrato `lib/coords.ts`; `CompareScreen` (grid).
- **Novo:** upload+corte, offsets, planta-fonte, remonta+dedup, export PNG, tela de upload.

## 1. Modelo de dados (Alembic aditivo — mínimo)

Schema atual já cobre L e O: `datasets.tile_w/tile_h` = **Lado**, `datasets.overlap` =
**Overlap**. `tiles.image_width/height` = tamanho **real** do pedaço. Só falta posição e
fonte (confirmado contra `models.py`):

- `tiles`: **+`offset_x int not null`**, **+`offset_y int not null`** (canto do pedaço na
  planta, em px).
- `datasets`: **+`source_png bytea null`** (planta-fonte; fundo do export).

`ponytail:` nada de tabela nova nem coluna `tile_side` duplicada — reusa
`tile_w`/`tile_h`/`overlap`. Migration aditiva, sem drop.

## 2. Corte + upload (backend, Pillow)

- Dep: **Pillow** (add ao `pyproject.toml` se faltar). `ponytail:` stdlib-de-imagem do
  Python; não reinventar crop.
- **Endpoint novo:** `POST /datasets/upload` (multipart): `name`, `tile_side` (L),
  `overlap` (O), `image` (PNG). Valida na fronteira: **L ∈ [500,2000]**, **O ∈ [50,200]**,
  **O < L**, imagem começa com magic PNG, nome único (409 se existe). `ponytail:` valida —
  é fronteira de confiança.
- **Teto de tiles (C7):** constante `MAX_TILES` no topo (ex. `500`). Antes de cortar,
  calcular `n_cols·n_rows`; se `> MAX_TILES` → **409** com mensagem. Guard de uma linha
  contra planta gigante travar o request síncrono.
- **Geometria (determinística; a gente é dona):**
  - `stride = L - O`.
  - starts num eixo de tamanho `dim`: começa em `0` e soma `stride` enquanto
    `start + L < dim`.
  - **Fechamento de borda (C6):** o start clampado `last = max(0, dim - L)` só entra **se
    avança ≥ stride** sobre o último:
    `if not starts or last - starts[-1] >= stride: starts.append(last)`.
    Isso evita **tile-fantasma** (dois starts colados com overlap patológico) e a colisão
    `col` duplicado em `uq_tiles_dataset_row_col` (IntegrityError).
  - `dim ≤ L` → **1 tile** (start=0, tamanho=dim).
  - Cada tile: recorta `[x : x+min(L, dim-x)]` × idem Y; guarda `offset_x/offset_y = start`,
    `image_width/height` = tamanho **real** (< L nas bordas), `image_png`, `row`/`col` =
    índice no grid, **`gabarito_items = []`, `ia_items = NULL`** (preenchido só depois).
- Guarda `source_png` = imagem inteira; cria `Dataset` com `tile_w=tile_h=L, overlap=O`.
- **Check runnable (C6):** self-check que corta imagens sintéticas (incl. `dim<L`, `dim==L`,
  `dim==L+1`, `dim` não-múltiplo de stride, borda 1px-após-múltiplo) e afirma: (a) tiles
  cobrem 100% da área, (b) nenhum pixel fora, (c) **todo par de starts adjacentes avança ≥
  stride** (salvo `dim ≤ L`) — sem (c) o teste mascara o tile-fantasma.

## 3. Marcação — JÁ EXISTE

Editor por tile, coord canônica **normalizada 0–1000** `[yMin,xMin,yMax,xMax]`. Persiste via
`PATCH /datasets/{name}/tiles/{row}/{col}/gabarito`. **Nada muda.**

## 4. Remonta + dedup de costura (backend)

**Onde roda (C4):** in-memory, **dentro do handler do `GET .../export.png`, a cada
request**. NÃO persiste. Nenhuma coluna, tabela ou endpoint novo.

- **Mapear (C2/C3):** pra cada tile, pra cada box, **reusar o contrato canônico** —
  `norm_to_px(box, tile.image_width, tile.image_height)` e somar `(tile.offset_x,
  tile.offset_y)` ao resultado. **NÃO reescrever a conversão** (o bbox é y-first
  `[yMin,xMin,yMax,xMax]` → `(x0,y0,x1,y1)`; passar o array cru, sem desempacotar à mão,
  evita espelhar na diagonal). Denominador da escala = **`tiles.image_width/height`
  (tamanho real)**, NUNCA `datasets.tile_w` (=L nominal, erra nos tiles de borda clampados).
- **Dedup — greedy, predicado corrigido (C1):** ordena por área desc; percorre; um box novo
  funde num já-aceito se:

  ```
  funde(A,B)  ⟺  A.type == B.type  E  ( IoU(A,B) ≥ 0.6  OU  containment(A,B) ≥ 0.7 )
  onde containment = área(A∩B) / min(área A, área B)
  ```

  O termo **containment** cobre o duto **cortado na costura**: um tile o vê inteiro, o
  vizinho o vê **truncado** → IoU cai abaixo de 0.6 (Amazon L=1200/O=125: IoU=0.50 → sem
  containment, duplicata escapa), mas o box menor está quase todo contido no maior →
  containment≈1 → funde. Guard `mesmo type` evita fundir dutos distintos colados.
  Sobrevivente = box de **maior área** (mantém sua tag; empate de tag → `ambiguous`).
  `# ponytail: O(n²) greedy; spatial hash por célula só se a planta ficar densa.`
- **Fallback (C1, plano B, NÃO default):** se o sample da Amazon ainda mostrar duplicata,
  recortar a coincidência à zona de overlap dos dois tiles de origem. Só sob evidência.
- **Check runnable (C1c/C10):** self-check com boxes sintéticos: (a) mesmo duto **truncado
  assimetricamente** em 2 tiles (IoU medido entre 0.4 e 0.6) → **1 box**; (b) 2 dutos
  distintos vizinhos (IoU baixo, containment baixo) → **2 boxes**; (c) documenta o caso C10
  (duto partido fora da faixa de overlap → 2 parciais, comportamento esperado hoje).

## 5. Export PNG (backend, Pillow)

- **Endpoint:** `GET /datasets/{name}/export.png` → `image/png`.
- **Guard (C9):** se `source_png` for `NULL` (dataset legado, não criado via upload) →
  **422** legível ("dataset não criado via upload"), não deixar `Image.open(None)` estourar
  500.
- Fundo = `source_png` em **grayscale + clareado** (esmaecido, ex. blend com branco ~60%)
  pro box saltar.
- Desenha cada box da lista dedup: **contorno grosso de alto contraste + tag ao lado**.
  - `ponytail:` **1 cor forte fixa** (ex. magenta/vermelho saturado) com **outline escuro**
    (borda dupla clara/escura) pra ler em fundo claro OU escuro — **não** paleta por tag,
    **não** a cor do duto. Cor/espessura/opacidade em constantes no topo, fáceis de ajustar.
  - **Sample-gate:** gerar 1 PNG de amostra da Amazon pro Patrick conferir a olho; ajustar
    se ele pedir. (PRD §8.)
- **Precisão (C5):** a remontagem é **lossless até arredondamento inteiro** (não "exata" —
  `px_to_norm` faz `_round3` e a escala não é inteira). Export arredonda pra int; erro ≤ 1px
  por aresta.
- **Check runnable:** gera export da Amazon; afirma `dims(export) == dims(source)`, que N
  boxes foram desenhados, e erro de posição **≤ 1px** (NÃO igualdade).

## 6. Front (mínimo)

- **Tela de upload (C8):** campo nome + **slider Lado (500–2000)** + **slider Overlap
  (50–200)** + file input → `POST /datasets/upload` (multipart). Essa tela **substitui** o
  `NewDatasetForm` de criação. O `POST /datasets` antigo fica só pra datasets legados; o
  export exige `source_png != NULL`. `ponytail:` reusa o padrão de form/estado do
  `CompareScreen`; não cria roteador novo.
- **Botão "Exportar planta"** no dataset → baixa `export.png` (link direto pro endpoint).
- `ponytail:` reusa o grid de tiles e o editor existentes; zero componente novo além da
  tela de upload e do botão.

## 7. Aceite

Igual PRD §8, mais os **checks runnable** das §2/§4/§5 e:
`pytest` (corte + fechamento de borda, mapa de coord, **dedup na emenda truncada**) +
`pnpm typecheck && build` verdes.

## 8. Fora / adiado + limitações conhecidas (ponytail — nomeando o que NÃO fazer)

- **C10 — limitação conhecida:** duto cortado **exatamente na costura, fora da faixa de
  overlap**, pode aparecer como **2 parciais** (IoU≈0, containment baixo — o dedup não junta,
  e não deve). Fusão de co-lineares adjacentes fica **adiada ao sample-gate**; só implementa
  se o sample mostrar que dói. `# ponytail:` não construir geometria de co-linear agora.
- `type: circular` usa a **bbox** no IoU/containment (não geometria de círculo) —
  aproximação aceitável, 1 comentário no dedup marca o teto.
- Sem PDF. Sem paleta de cor por tag (até o sample pedir). Sem tabela nova. Sem sync
  galeria↔comparador. Sem auth. Sem otimização de dedup até a densidade doer. Sem tocar no
  `PATCH` de gabarito que já funciona.

## 9. Ordem de build (codex)

1. Migration (offsets + source_png) + `POST /datasets/upload` + corte (fechamento de borda +
   MAX_TILES) + self-check corte.
2. Front: tela de upload com sliders (substitui NewDatasetForm). Prova: sobe amazon-14p, vê
   o grid de 48 tiles.
3. Remonta (reuso `norm_to_px`) + dedup (IoU **OU** containment) + self-check emenda truncada.
4. Export PNG (guard source_png NULL) + botão + **sample pro Patrick** → ajusta visibilidade.

---

## 10. F4 — Pré-marca com Gemini (extensão)

Entre cortar e marcar: o Gemini pré-desenha os boxes; humano ajusta no editor (transição
`ia`→`corrigido` já existe). Grava em `gabarito_items(status=ia)`.

### 10.1 Dados
- `datasets`: **+`legend_json jsonb null`** (legenda do pavimento; nullable pra datasets
  antigos sobreviverem, **exigida na API do upload**).

### 10.2 Upload (estende o endpoint F0)
- `POST /datasets/upload` passa a aceitar TAMBÉM `legend` (UploadFile `.json`). Valida:
  **JSON válido + não-vazio** → guarda em `legend_json`. **422** se faltar/inválido. (PNG
  continua obrigatório.)

### 10.3 Config Gemini
- `GEMINI_API_KEY` + `GEMINI_MODEL` (=`gemini-3.5-flash`) via `app/config.py` (env; key em
  `mep-gabarito/.env`, gitignored — R1). SDK: **google-genai** (add ao pyproject).

### 10.4 Pré-marca (endpoint por tile)
- `POST /datasets/{name}/tiles/{row}/{col}/premark`: chama Gemini com **[imagem do tile +
  prompt fixo (`docs/f4-gemini/prompt-deteccao-dutos.md`) + `legend_json` do dataset como
  contexto + response_schema (`docs/f4-gemini/schema_output.md`, structured output:
  `response_mime_type=application/json`)]** → array JSON → mapeia CADA item:
  `duct_bbox_2d`→`bbox_2d`, `duct_type`→`type`, `color`→`cor`, `text`→`text`, `status="ia"`,
  `id=uuid`, `ambiguous=false` → grava `tile.gabarito_items`. Retorna `TileDetail`.
- **Mapear EXPLÍCITO** `duct_bbox_2d`→`bbox_2d` (NÃO passar cru pro `parse_items` — a ordem
  de `BBOX_KEYS` pegaria `tag_bbox_2d`, o rótulo). Descarta item sem `duct_bbox_2d` válido.
  Ignora extras (`tag_bbox_2d`, `pathPoints`, `angle_deg`, `touches_tile_edge`) no v1.
- Prompt/schema lidos de `docs/f4-gemini/` (resolve via `Path(__file__).parents[2]`).
- `ponytail:` 1 call por tile; sem cache, sem fila no backend.
- **Self-check:** mapeia um array Gemini fake (com `tag_bbox_2d` + `duct_bbox_2d`) → afirma
  `bbox_2d == duct_bbox_2d` (NÃO o tag) e `status=="ia"`.

### 10.5 Front
- Upload: **+ 2º file input legenda (`.json`), obrigatório**; link pro template.
- Botão **"Pré-marcar com IA"** no dataset → **fila front-driven**: pega tiles com
  `gabarito_items` vazio, POSTa `premark` um a um, mostra `X/N`, para ao acabar.

### 10.6 Fora do F4
- Sem overwrite de tile já marcado (fila só processa vazios). Sem geometria de `pathPoints`.
  Sem legenda por textarea. Sem retry sofisticado (re-rodar a fila retoma os que faltam).
