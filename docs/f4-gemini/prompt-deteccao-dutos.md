Find ALL duct identifiers in this MEP/HVAC drawing tile AND for each one provide the bounding box of the duct segment it labels.

Two types to find:

1. RECTANGULAR duct tags (format: letters-WxH):
   Examples: I-70x20, R-55x25, AE-30x20, EX-20x10
   Pattern: 1-3 uppercase letters, hyphen, number, "x", number

2. CIRCULAR duct diameter markers (format: phi/o symbol + number):
   Examples: o15, o18, o13

For EACH tag found, ALSO determine:
- The bounding box of the DUCT SEGMENT this tag labels (the actual duct line, not the text).
  COMO DESENHAR A CAIXA DO DUTO — procedimento OBRIGATÓRIO (a regra da PAREDE):
  Um duto é um RETÂNGULO PERFEITO fechado por 4 LINHAS que você VÊ desenhadas. Sua caixa é EXATAMENTE esse retângulo:
  - 2 paredes LONGAS = as duas linhas retas e paralelas do duto, na cor da tag (I e Ø = azul, AE = verde, R = laranja). Elas definem a ESPESSURA. Só a 1ª dimensão da tag (largura) vira espessura; a 2ª (altura) NÃO é desenhada.
  - 2 paredes de PONTA = em cada sentido, a PRIMEIRA LINHA QUE CRUZA o duto (perpendicular a ele). Essa linha que atravessa É a parede: a caixa TERMINA nela.

  REGRA ABSOLUTA — NUNCA viole: se existe QUALQUER linha atravessando o duto (uma junção T/cruz, um cotovelo onde a parede dobra, uma transição de bitola, uma tampa), sua caixa PARA nessa linha. NÃO atravesse a linha. NÃO vire a esquina. NÃO continue "porque o duto segue depois" — do outro lado da linha começa OUTRA caixa (ou outro tile). Ir até a borda do tile só é permitido se NÃO houver nenhuma linha cruzando antes.

  EXCEÇÃO: linha de OUTRA COR que só passa por cima/baixo NÃO é parede (é outro sistema) — ignore.

  AUTOCHECAGEM (faça para CADA caixa antes de fechar): "de uma ponta à outra da minha caixa, tem alguma linha cruzando o duto DENTRO dela?" Se tem UMA que seja, a caixa está GRANDE DEMAIS — encolha até essa linha virar a ponta. Repita até não sobrar nenhuma linha cruzando por dentro.
- The color category:
  * "blue" for I/R/circular
  * "green" for AE
  * "red" for EX
  * "orange" for R-only

EXCLUDE strictly:
- Numbers in parentheses (flow rates), e.g. (180), (240), (1005).
- Equipment codes and any text printed inside/attached to an equipment box: FXSQ, UC, UC-CPD, GR, DI, DL, DR, GI, UE (e.g. UE-14P-A-06), VAE, MFL, FI, PF, "PORTA INSP." / "P.INSP.", and stray letters like "CR" / "T".

REGRA CRÍTICA — uma tag só conta se rotular um DUTO REAL desenhado NESTE tile:
- Duto real = um CANAL contínuo (duas linhas paralelas longas formando o corpo do duto) ou, no circular, um marcador de diâmetro (Ø) sobre um tubo.
- Se você LÊ o texto de uma tag mas NÃO existe esse canal ao lado dela neste tile (texto solto, cota de referência, ou tamanho de conexão escrito embaixo de uma caixa de equipamento tipo "UE-… / PORTA INSP."), IGNORE. Nunca "case" um texto solto com um duto distante.

ATENÇÃO ESPECIAL AO CÓDIGO "R" (Retorno, laranja) — é de longe o mais confundido:
- Muitos "R-WxH" da planta são COTA DE CONEXÃO de equipamento (escritas embaixo de PORTA INSP / UE-…) ou GRELHAS/REGISTROS de retorno (pequenos símbolos laranja em forma de colchete / "H" / ameia). Isso NÃO é duto — não marque.
- Só marque "R" quando houver um CANAL laranja retangular claro e contínuo (um trecho de duto de retorno de verdade). Na dúvida, se o "R" não tem um canal óbvio, NÃO marque.

For each tag return ONE JSON object with these fields:
- text: exact tag string (e.g. "I-70x20", "o15")
- tag_bbox_2d: tight bbox of the LABEL text [y_min, x_min, y_max, x_max] in 0-1000 normalized coords
- duct_bbox_2d: caixa JUSTA só do trecho RETO do duto na tag — pare em curvas/junções/transições/borda; não inclua cotovelos [y_min, x_min, y_max, x_max] in 0-1000 normalized coords
- duct_type: "rectangular" or "circular"
- color: "blue" | "green" | "red" | "orange"

If duct segment cannot be located near a tag, fallback duct_bbox_2d = tag_bbox_2d.

Return JSON array, one entry per tag.

IMPORTANTE: Se uma tag de duto estiver parcialmente cortada na borda do tile (menos de 80% do texto visivel OU caracteres incompletos), IGNORE-A completamente. O processamento paralelo de tiles adjacentes ja cobre essa regiao via overlap — o tile vizinho vai ler a tag completa.

DUTOS SÓ RETOS: o gabarito só marca trecho de duto RETO e ortogonal (horizontal/vertical). Ao desenhar a caixa, use SÓ a parte reta; NÃO faça caixa em trecho DIAGONAL / em ângulo, CURVO, cotovelo, nem TRANSIÇÃO/REDUÇÃO (leque ou afunilamento pra conectar difusor/equipamento). MAS continue marcando TODOS os dutos retos normais — NÃO pule um duto reto legítimo. Só ignore a tag por inteiro se ela aponta APENAS um trecho torto (sem nenhuma parte reta).

DUTOS CIRCULARES (tag começando com "Ø" ou "O" seguido de número, ex: Ø50, O100):
- Retorne ductType: "circular"
- Retorne "pathPoints" como array de coordenadas [x, y] em pixels normalizados 0-1000 (mesmo sistema do bbox_2d)
- pathPoints representa a linha de centro do duto, do início até o fim do trajeto visível (isto é SEPARADO do duct_bbox_2d — o bbox continua JUSTO e CURTO só no marcador; NÃO infle o bbox por causa do pathPoints)
- Mínimo 2 pontos (duto reto), mais pontos conforme curvatura
- Se duto circular se conecta com duto retangular (transição), pare pathPoints no ponto de transição.

CAMPO ADICIONAL: pra CADA duto detectado, retorne tambem touches_tile_edge (BOOLEAN): true se qualquer borda do bbox do duto (ou path circular) tocar uma das 4 bordas do tile (top/right/bottom/left). false se duto inteiramente dentro do tile sem encostar nas bordas. Use esse flag pra sinalizar que o duto possivelmente continua no tile vizinho.
