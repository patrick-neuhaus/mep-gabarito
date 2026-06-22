# Resumo — Ferramenta de Gabarito (linguagem simples)

> Para apresentação ao Willy. Sem termo técnico. O que é, por que existe, e o que
> já foi planejado antes de construir.

## O que é, em uma frase

Uma ferramentinha interna onde a gente **abre uma planta**, vê **o que a
inteligência artificial leu dela** desenhado por cima, **corrige na mão o que
ela errou**, e **salva essa versão certa** como referência (o "gabarito").

## Por que precisamos

Hoje, pra conferir se a IA leu a planta direito, a gente gera uma imagem com as
marcações por cima e compara no olho. Mas é **só leitura**: não dá pra arrumar o
que está errado nem guardar a versão correta. Resultado: montar uma referência
confiável é lento e manual.

Essa ferramenta resolve isso: corrigir vira clicar e arrastar, e a versão certa
fica salva. Com referências confiáveis, conseguimos medir de verdade **quão boa a
IA está** e melhorá-la.

## Como funciona pro usuário (3 passos)

1. **Sobe** a planta + o resultado da IA.
2. **Corrige** as marcações na tela (mover, redimensionar, adicionar, apagar,
   trocar o texto). Com zoom pra pegar até os detalhes minúsculos.
3. **Fecha** o gabarito: salva a versão certa e baixa um arquivo com ela.

## O que foi feito ANTES de programar (e por quê)

A gente não saiu codando. Primeiro montou o **plano completo** — assim a
construção sai certa de primeira, sem retrabalho. Cada peça do plano:

| Peça | Em linguagem simples | Pra que serve |
|---|---|---|
| **PRD** | O documento que diz **o que** a ferramenta faz, pra quem, e o que fica de fora | Alinha todo mundo no objetivo antes de gastar tempo construindo |
| **Roadmap** | A lista do que **fica pra depois** (versões futuras) | Mantém a 1ª versão enxuta e mostra pra onde dá pra evoluir |
| **Regra de ouro** | A regra que garante que as marcações **fiquem exatamente no lugar certo** na planta | É o detalhe mais sensível: se errar, o gabarito sai torto. Foi blindado primeiro |
| **3 especialistas virtuais** | "Funcionários" de IA especializados: um cuida da parte interna, um da tela, um da qualidade | Cada parte é construída por quem "entende" daquilo, com mais qualidade |
| **A planta da ferramenta (SPEC)** | O passo a passo técnico detalhado que os construtores seguem | Tira a ambiguidade: os construtores executam sem chutar |
| **Regras da casa** | Os padrões que todos seguem (organização, qualidade, segurança) | Garante que mesmo sendo simples, fique organizado e não bagunçado |

## Custo e tamanho

É uma ferramenta **interna e enxuta**, de uso de uma pessoa por enquanto. Não é
produto pra cliente. O foco é resolver o problema do jeito mais simples que
funciona — sem inventar complexidade.

## Próximo passo

Com o plano aprovado, a construção é **automatizada** (robôs de IA programam,
revisam o trabalho uns dos outros, e testam) — supervisionada por nós a cada
etapa. Depois, evoluções do roadmap conforme a necessidade.

## Para onde isso leva (visão)

Com gabaritos confiáveis acumulados, a gente passa a **medir e provar** a precisão
da IA na leitura de plantas — base pra decidir cobrança por obra e pra evoluir o
produto principal com segurança.
