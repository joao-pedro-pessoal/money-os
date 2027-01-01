# Como a equipa trabalha

O Money OS está organizado como uma empresa pequena. O dono dirige e decide. Cada área tem uma
página com o que faz, o que pode mudar e o que tem de pedir. Qualquer assistente pode trabalhar em
qualquer área: a página é da área, não do assistente.

```text
                              DONO
              escolhe prioridades · aprova · publica
                               │
   ┌────────────┬──────────────┼──────────────┬────────────┐
Produto     Engenharia    Crescimento    Operações     Suporte
e design                                  e legal
o que se    o que faz     como as        contas,       o que as
faz e como  funcionar     pessoas        custos e      pessoas
se vê                     chegam         regras        dizem
```

| Área | Entrega | Página |
| --- | --- | --- |
| Produto e design | Propostas, maquetes, textos da app | [Abrir](areas/1-produto-design/inicio.md) |
| Engenharia | Código, testes, correções | [Abrir](areas/2-engenharia/inicio.md) |
| Crescimento | Vídeos, página pública, ficha da loja | [Abrir](areas/3-crescimento/inicio.md) |
| Operações e legal | Publicação, custos, cópias, Privacidade | [Abrir](areas/4-operacoes-legal/inicio.md) |
| Suporte | Respostas a quem usa e resumo do que pedem | [Abrir](areas/5-suporte/inicio.md) |

## Regras entre áreas

1. **Uma tarefa tem uma área responsável.** As outras ajudam, mas só essa entrega.
2. **Um assistente por tarefa e por ramo.** O ramo diz quem e onde: `claude/suporte-respostas`.
   Antes de começar, vê os ramos e os pull requests abertos.
3. **Cada área mexe só no que é dela.** Para o resto, deixa um pedido com a nota de passagem.
4. **No `TAREFAS.md`, cada um altera só a linha da sua tarefa.** É o ficheiro onde é mais fácil
   dois assistentes estragarem o trabalho um do outro.
5. **Quem faz não é o único a rever**, quando houver outro assistente disponível.
6. **As áreas não dão ordens umas às outras.** Se não concordarem, decide o dono.

## Um caminho habitual

Suporte resume um problema → Produto desenha a solução → o dono aprova → Engenharia constrói →
Operações confirma o que é preciso para publicar → o dono publica → Crescimento divulga.

Uma correção pequena não precisa de passar por todos.

## Pedir uma tarefa

A lista e o estado das tarefas estão só no [TAREFAS.md](../TAREFAS.md). Uma issue do GitHub é
opcional: serve quando um pedido passa por vários assistentes e precisa de um sítio para as notas de
passagem. Leva o ID da tarefa e fecha com o pull request. O modelo aparece ao criar uma issue.

## Começar uma conversa com um assistente

Copia e preenche o que está entre parênteses retos:

```text
Trabalhas na área de [ÁREA] do Money OS: github.com/joao-pedro-pessoal/money-os
Lê AGENTS.md e .ai/areas/[PASTA]/inicio.md, e mais nada até precisares.
Tarefa: [O QUE QUERES, NUMA FRASE]
Mexe só no que é da tua área. No fim, dá-me a nota de passagem de .ai/README.md.
```

Um assistente que só conversa e não abre o repositório também serve para propor, escrever e rever.
Cola-lhe a página da área a seguir à mensagem. O que ele entregar passa para o repositório por um
assistente que o consiga alterar. Não lhe coles dados reais, chaves nem mensagens de pessoas.

## Exemplos de pedidos

```text
Produto:     Desenha três formas de mostrar as contas a pagar no telemóvel. Só maquetes.
Engenharia:  Corrige o erro [ID] do TAREFAS.md, com um teste que o mostre.
Crescimento: Escreve o guião de um vídeo de 15 segundos sobre orçamentos.
Operações:   Diz-me o que falta para começar o teste fechado, por ordem.
Suporte:     Junta estas opiniões, já sem nomes, e diz-me o que se repete.
```

## Nota de passagem

Um assistente não lê as conversas dos outros. Esta nota vai no pull request ou na issue, ou o dono cola-a na
conversa seguinte.

```text
[Assistente] · [Área] → [Área seguinte]

Estado: em curso / bloqueado / para revisão / concluído
Tarefa: ID no TAREFAS.md, pull request e ramo
Feito: resultado e decisões que afetam a continuação
Verificado: testes ou evidência, e o que ficou por ver
Memória: registos lidos ou criados, ou "nada a registar"
Próximo passo: ação concreta e a área que a faz
```
