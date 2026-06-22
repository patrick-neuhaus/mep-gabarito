---
name: bbox-coord-contract
description: >
  Contrato único de coordenada de bounding box do mep-gabarito. Define o
  formato canônico (normalizado 0-1000, [yMin, xMin, yMax, xMax], igual ao
  output do Gemini e ao supply-mep), a conversão para/de pixels do editor, o
  parser tolerante de entrada e os golden cases. Backend, frontend e QA TÊM que
  obedecer este contrato igual. Use ao mexer em qualquer coisa que leia, edite,
  persista ou exporte bbox.
---

# bbox-coord-contract

Fonte única de verdade da coordenada. Drift aqui = gabarito desalinhado, pior
que o overlay estático. Se back e front divergirem nesta conversão, o produto
falha silenciosamente.

## Formato canônico (interno + persistência + export)

- **Normalizado 0-1000**, formato Gemini: `bbox_2d = [yMin, xMin, yMax, xMax]`.
- Mesma convenção do supply-mep (`apps/worker/src/workers/extraction_tag_pass1.ts:411`).
- `yMax > yMin`, `xMax > xMin`, todo valor `0 ≤ v ≤ 1000`.
- O editor (Konva) trabalha em **pixels**. Converte só na borda: ao carregar
  (norm→px) e ao fechar/exportar (px→norm). **Nunca** guarda px como verdade.

## Conversão (W, H = dimensões reais do PNG em px)

```
# norm -> px
x0 = xMin / 1000 * W
y0 = yMin / 1000 * H
x1 = xMax / 1000 * W
y1 = yMax / 1000 * H

# px -> norm  (arredondar SÓ aqui, no export)
xMin = round(x0 / W * 1000, 3)
yMin = round(y0 / H * 1000, 3)
xMax = round(x1 / W * 1000, 3)
yMax = round(y1 / H * 1000, 3)
```

Clamp em `[0, 1000]` no export. Arredondar só uma vez (no px→norm); arredondar
no meio acumula drift.

## Parser tolerante de entrada

- Array de itens: aceita `result` | `items` | `results` | `segments` | array cru.
- bbox de qualquer chave: `bbox_2d` | `box_2d` | `tag_bbox_2d` | `duct_bbox_2d` | `bbox`.
- Campos ausentes → default: `cor=null`, `categoria=null`, `ambiguous=false`,
  `type="rectangular"`, `status="ia"`.
- Item inválido (não 4 números, fora de 0-1000, yMax≤yMin ou xMax≤xMin) entra
  numa lista de **ignorados visível ao usuário** — nunca some calado.

## Golden cases (imagem real: `Pedaço Amazon 14P.png`, W=1900, H=839)

| text | bbox_2d (norm) | px [x0,y0,x1,y1] (≈) | forma |
|---|---|---|---|
| I-25x25 | [388, 252, 417, 301] | [478.8, 325.5, 571.9, 349.9] | wide-short (label) |
| o15 | [320, 161, 388, 175] | [305.9, 268.5, 332.5, 325.5] | tall-thin (símbolo ø) |

Round-trip obrigatório: norm→px→norm reproduz o input dentro de ±0.5 (tolerância
de arredondamento). Golden test verde **antes** de qualquer UI (build passo 2).

## Gotchas

- **Ordem é [y, x, y, x], não [x, y, x, y].** Trocar parece funcionar em imagem
  quadrada e quebra em imagem larga (1900×839). Já confirmado contra o desenho.
- Ler `W`/`H` do PNG real no upload. **Não** hardcodar 1900×839.
- `status` marca proveniência: `ia` (intacto) / `confirmado` (revisto, igual) /
  `corrigido` (alterado) / `novo` (criado à mão). Campo aditivo, não quebra
  comparação com o output da IA.
