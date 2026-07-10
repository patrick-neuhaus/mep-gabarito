# Legenda de dutos — guia visual de reconhecimento

> Objetivo: este arquivo é a minha "visão" da legenda. Quando eu for analisar um
> trecho da planta num loop, uso as descrições abaixo para identificar cada tipo
> de duto pela COR da linha, pelo PREENCHIMENTO, pelo ESTILO DO TRAÇO e pela
> LETRA-CÓDIGO que costuma acompanhar o duto no desenho.
>
> Só estão aqui os itens que são DUTOS (mais 2 itens correlatos: difusores/grelhas
> e dutos flexíveis, porque aparecem ligados à rede de dutos). Equipamentos e
> acessórios puros foram deixados de fora.

---

## ⚠️ REGRA GERAL (ler ANTES de tudo)

**Duto SEM TAG não deve ser lido.** Só considero um duto se ele tiver a
LETRA-CÓDIGO associada no desenho (I, R, AE, E, Ø, etc.). Se um trecho parece um
duto pela cor/forma mas NÃO tem tag, eu IGNORO esse trecho — não conta, não entra
no resultado do loop.

- Tag presente (I / R / AE / E / Ø …) → duto válido, processar.
- Tag ausente → **descartar**, mesmo que a cor/forma bata com a legenda.

A cor da borda e o preenchimento servem só para CLASSIFICAR o duto depois que a
tag confirmou que ele deve ser lido. A tag é o filtro de entrada; a cor é a
classificação.

---

## Como cada duto aparece na planta

Cada duto é desenhado como um RETÂNGULO/CANAL (duas linhas paralelas formando o
corpo do duto). O que diferencia um do outro é a **cor da borda** e o
**preenchimento**. A letra-código (I, R, AE, E, Ø) costuma estar escrita dentro
ou ao lado do trecho.

### 1. Insuflação com isolamento INTERNO — código "I"
- **Visual:** borda **CIANO / azul-claro (turquesa)**, SEM preenchimento (interior branco/vazio).
- **Significado:** Duto de insuflação novo, retangular, aço galvanizado, isolado internamente (forro interno).
- **Como distinguir do item 2:** mesma família "I", mas este é ciano (isolamento interno).

### 2. Insuflação com isolamento TÉRMICO (externo) — código "I"
- **Visual:** borda **AZUL-ESCURO / azul-marinho (índigo)**, SEM preenchimento.
- **Significado:** Duto de insuflação novo, retangular, aço galvanizado, isolado termicamente (isolamento por fora).
- **Como distinguir do item 1:** mesma letra "I", mas a cor é azul escuro, não ciano.

### 3. Retorno — código "R"
- **Visual:** borda **LARANJA / âmbar**, SEM preenchimento.
- **Significado:** Duto de retorno novo, retangular, aço galvanizado, isolado termicamente.

### 4. Ar externo — código "AE"
- **Visual:** borda **VERDE (verde vivo)**, SEM preenchimento.
- **Significado:** Duto de ar externo novo, retangular, aço galvanizado, isolado internamente.
- **Obs.:** no desenho a letra costuma ser "AE".

### 5. Exaustão — código "E"
- **Visual:** borda **VERMELHA / vermelho-salmão (rosado)**, SEM preenchimento.
- **Significado:** Duto de exaustão novo, retangular, aço galvanizado.

### 6. Dutos flexíveis circulares — código "Ø" (diâmetro)
- **Visual:** desenhados como **CÍRCULOS / formas ovais (não retângulos)**, em **AZUL**, normalmente com um **símbolo de registro borboleta** (damper) no trecho. Aparecem como conexões redondas.
- **Significado:** Dutos circulares flexíveis novos com registro borboleta de regulagem (tipo "Sonodec"): embutidos nos trechos ocultos, semi-rígidos nos trechos aparentes.
- **Como distinguir:** é o único que NÃO é retangular — formato redondo é a pista principal.

---

## Dutos EXISTENTES (não são novos — atenção ao preenchimento/traço)

### 7. Existentes a MANTER
- **Visual:** borda **PRETA**, SEM preenchimento, traço contínuo (sólido).
- **Significado:** Equipamentos, dutos e acessórios existentes que ficam (manter).

### 8. Extração de fumaça existente — RECHAPEAR
- **Visual:** preenchimento com **HACHURA DIAGONAL AMARELA / oliva** (linhas inclinadas amarelas dentro do retângulo).
- **Significado:** Dutos de extração de fumaça existentes, a rechapear (recobrir).
- **Pista:** é o único com hachura AMARELA.

### 9. Existentes a REAPROVEITAR / realocar
- **Visual:** preenchimento com **HACHURA DIAGONAL VERMELHA** (linhas inclinadas vermelhas).
- **Significado:** Equipamentos, dutos e acessórios existentes a reaproveitar (relocar).
- **Pista:** hachura VERMELHA = reaproveitar (≠ hachura amarela = fumaça).

### 10. Existentes a RETIRAR / remover
- **Visual:** borda **VERMELHA TRACEJADA** (linha pontilhada/tracejada), SEM preenchimento.
- **Significado:** Equipamentos, dutos e acessórios existentes a retirar (remover).
- **Pista:** o TRACEJADO é a marca de "remover".

---

## Itens correlatos à rede de dutos (úteis no contexto)

### 11. Difusores / grelhas novos
- **Visual:** borda **MAGENTA / rosa-pink**, SEM preenchimento.
- **Significado:** Difusores e grelhas novos a instalar (saídas de ar nas pontas dos dutos).

### 12. Acessórios novos da rede de dutos/hidráulica
- **Visual:** borda **MAGENTA / rosa-pink** (mesma cor dos difusores).
- **Significado:** Acessórios novos para rede de dutos/hidráulica.

---

## Tabela rápida (cola visual para o loop)

| Cor / estilo da linha            | Preenchimento        | Código | O que é                                  | Novo/Existente |
|----------------------------------|----------------------|--------|------------------------------------------|----------------|
| Ciano (turquesa)                 | vazio                | I      | Insuflação, isolamento INTERNO           | Novo           |
| Azul-escuro (marinho)            | vazio                | I      | Insuflação, isolamento TÉRMICO           | Novo           |
| Laranja                          | vazio                | R      | Retorno                                  | Novo           |
| Verde                            | vazio                | AE     | Ar externo                               | Novo           |
| Vermelho (salmão)                | vazio                | E      | Exaustão                                 | Novo           |
| Azul, formato REDONDO            | —                    | Ø      | Flexível circular + registro borboleta   | Novo           |
| Preto, contínuo                  | vazio                | —      | Existente a MANTER                        | Existente      |
| —                                | hachura AMARELA      | —      | Extração de fumaça (rechapear)           | Existente      |
| —                                | hachura VERMELHA     | —      | Existente a REAPROVEITAR/realocar        | Existente      |
| Vermelho TRACEJADO               | vazio                | —      | Existente a RETIRAR/remover              | Existente      |
| Magenta (pink)                   | vazio                | —      | Difusores/grelhas novos                   | Novo           |
| Magenta (pink)                   | vazio                | —      | Acessórios novos                          | Novo           |

### Regras-chave para não confundir
- **SEM TAG = NÃO LER.** Só processo o duto se houver letra-código (I/R/AE/E/Ø). Trecho sem tag é descartado, mesmo batendo cor/forma. (ver "REGRA GERAL" no topo)
- **Cor da borda** separa a FUNÇÃO do duto novo (ciano/azul/laranja/verde/vermelho).
- **Preenchimento sólido vazio** = duto novo retangular; **hachura** = existente; **tracejado** = remover.
- **Formato redondo** = flexível (Ø), único que não é retângulo.
- **Duas cores de azul:** ciano = isolamento interno; azul-escuro = isolamento térmico.
- **Duas hachuras:** amarela = fumaça existente; vermelha = reaproveitar.
