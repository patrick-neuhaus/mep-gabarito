# PRD — mep-gabarito: Fábrica de Gabarito (v2)

> Status: **proposta, aguarda aprovação do Patrick (R4)**. Substitui a intenção de
> produto do `docs/PRD.md` antigo (drifted — revisado/removido na limpeza final).
> Lane: **codex-delegate**, build no estilo **ponytail** (lazy senior dev: o mínimo que
> funciona, reusa o que já existe). Skill: `Github/dev-senior`.
>
> **Design técnico e modelo de dados → `docs/SPEC-fabrica-gabarito.md`.**

---

## 1. Problema

O app hoje são dois mundos colados (Galeria local + Comparador servidor), o corte da
planta é feito por fora, e **não existe remontagem**. O trabalho acontece por *tile* solto
— nunca pela planta inteira. Dá pra marcar um pedaço, mas não dá pra **produzir o gabarito
de uma planta e uma imagem de conferência dela**, que é o que o negócio precisa.

## 2. O que a gente quer (norte)

O app é uma **fábrica de gabarito**, não um teste. Fluxo linear:

```
sobe planta (PNG dutos isolados) + nome + Lado + Overlap
  → CORTA em tiles (Lado × Lado, com Overlap)
  → MARCA / VALIDA os dutos por tile (editor)
  → REMONTA as marcações na planta inteira (dedup de costura)
  → EXPORTA PNG: planta esmaecida + marcações (box + TAG) por cima, box bem visível
```

A imagem vai pro **Vinicius**, que **não usa o app** — ele confere e rabisca no Paint (ou
o que for) os dutos que faltaram, **só a caixa, sem tag**. A validação dele tem que ser
sem atrito. **O "teste" (comparar IA × gabarito) NÃO mora no app.**

## 3. Usuários

- **Operador interno** (quem marca): sabe o fluxo; entra pela tela de upload.
- **Vinicius** (revisor externo): recebe só o **PNG**; não toca no app.

## 4. Escopo — DENTRO

1. **Upload = criar um dataset nomeado.** Na hora de subir, informa: **nome do dataset**,
   **Lado (L)**, **Overlap (O)** e a **imagem** da planta. Cada PNG vira um dataset (uma
   "pasta"). Guarda **a planta-fonte E os pedaços**.
2. **Corte dinâmico.** L e O escolhidos no upload por **sliders**: Lado **500–2000px**,
   Overlap **50–200px**. (Teste Amazon: L=1200, O=125.)
3. **Grid de tiles** pra marcar; **editor** por tile (arrasta/redimensiona/adiciona/apaga a
   **caixa**).
4. **Validar** tile (marcar como pronto).
5. **Remontar** as marcações no espaço da planta inteira, com **dedup de costura**.
6. **Exportar** a planta: **PNG**, esmaecida + marcações (box + tag) por cima, **box bem
   visível**.

## 5. Escopo — FORA

- Rodar IA / calcular acerto (é "o teste", mora fora do app).
- Vinicius editar dentro do app (ele rabisca a imagem por fora).
- **PDF** (só PNG, pra enxugar escopo).
- Auth, multi-obra, versionamento, histórico.
- **Comparador IA×gabarito**: **secundário e escondido**, não evoluído aqui. A métrica
  `pctAcerto` é enganosa (só cobertura exata do gabarito, não desconta IA sobrando → 100%
  falso); trocar por precision+recall **se** encostar — não neste PRD.

## 6. Fluxo clique-a-clique

`Upload (nome + L + O + imagem) → app corta e cria o dataset → grid de tiles → clica tile →
editor (marca/corrige) → Validar → repete → botão "Exportar planta" → baixa PNG.`

Uma tela de entrada, um grid, um botão de saída. Sem os dois mundos de hoje.

## 7. Como o dedup de costura funciona (linguagem simples)

*(Você pediu isso explicado sem tecniquês — aqui vai. O "como" técnico está no SPEC.)*

Porque os pedaços se **sobrepõem** (o overlap), um duto que cai bem na divisa entre dois
pedaços é marcado **duas vezes** — uma em cada pedaço. Se a gente só colar as marcações de
volta na planta, esse duto apareceria com **duas caixas quase idênticas** empilhadas.

O dedup resolve como quem **junta duas fotos panorâmicas**: onde elas se sobrepõem, o mesmo
poste aparece nas duas — você mantém **um só**. Depois de trazer todas as caixas pra
posição real na planta inteira, o app olha caixas que estão **praticamente no mesmo lugar**:

- Duas caixas que se cobrem **quase totalmente** = é o mesmo duto marcado em dois pedaços →
  **junta numa só**.
- Caixas em lugares diferentes = dutos diferentes → **ficam as duas**.

A régua é **o quanto as caixas se cobrem**: cobertura quase total = mesmo duto = funde;
cobertura pequena = dutos diferentes = mantém.

**O cuidado (que você pediu):** o risco é juntar dois dutos *diferentes* que ficaram
colados, ou deixar passar uma duplicata. Por isso: (a) só funde quando a cobertura é
**muito alta** (dutos distintos, mesmo vizinhos, não fundem); (b) o teste de aceite **força
exatamente esse caso** (duto na emenda); (c) a gente **gera um PNG de amostra pra você
conferir a olho** antes de confiar.

## 8. Critérios de aceite

- Sobe `amazon-14p-dutos.png` com **L=1200, O=125** → app corta (~48 tiles) → marca alguns
  → **"Exportar planta"** → o PNG mostra a planta esmaecida + os boxes **no lugar certo**,
  **tag visível**, e um duto na **emenda aparece UMA vez** (sem duplicata).
- **Box bem visível** no PNG (fundo esmaecido, box em destaque que lê em qualquer fundo). A
  forma exata de destaque é validada gerando um **sample pra você conferir**; ajusta se
  precisar.
- `pytest` (corte determinístico, mapa de coord, dedup na emenda) + `pnpm typecheck &&
  build` verdes.

## 9. Faseamento

- **F0** — Upload + corte + dataset da planta cheia (prova com a `amazon-14p`).
- **F1** — Marcar/validar (✅ já pronto).
- **F2** — Remontar + dedup + export **PNG** (o coração + o entregável + o sample de
  visibilidade).
- Unify galeria→servidor e esconder o comparador entram **diluídos** ao longo de F0–F2.

## 10. Riscos (nível produto)

| Risco | Mitigação |
|---|---|
| Dedup junta dutos diferentes ou deixa duplicata | só funde com cobertura muito alta; aceite força o caso; sample pra conferir |
| Box não fica visível no PNG | fundo esmaecido + destaque de alto contraste; sample pra você aprovar |
| Banco cresce (fonte + pedaços por dataset) | aceitável agora; revisitar tamanho depois (decisão sua) |

## 11. Decisões travadas (Patrick)

- Corte **dinâmico** (sliders L 500–2000 / O 50–200).
- Cada upload = **dataset nomeado** (nome + L + O); guarda **fonte + pedaços**; tamanho do
  banco = depois; **revisar se o schema faz sentido / precisa migration** (ver SPEC).
- **Só PNG** (sem PDF).
- Comparador **secundário/escondido**.
- **Box visível é prioridade**; cor-do-duto é ruim; fundo esmaecido pro box saltar; melhor
  forma de destaque **a definir com sample**.
