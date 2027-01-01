# Regras de desenho do Money OS

Regras para qualquer ecrã novo ou alterado, no computador e no telemóvel,
nas duas edições (dinheiro e completa). Saíram da revisão de UX de 21/12/2026
(1 a 12) e do plano até ao lançamento de 23/12/2026 (da 13 em diante).
As regras técnicas (temas, tabelas, painéis do telemóvel, moeda) estão no
[guia técnico](../.ai/guia-tecnico.md); aqui está só o que a pessoa vê.

1. **Cada ecrã responde a uma pergunta.** A resposta é o número maior e está no
   topo. O resto explica-a ou leva a ela.
2. **Um número tem sempre contexto:** de que período é, do que faz parte e o que
   ficou de fora. Uma soma incompleta di-lo ao lado, não numa nota.
3. **O mesmo número é igual em todo o lado.** Uma transferência entre contas
   próprias nunca é entrada nem saída. Antes de somar, usa a função que já o faz.
4. **A cor tem significado.** Verde é dinheiro que entra ou está dentro do limite,
   vermelho é dinheiro que sai ou passou, âmbar é atenção. O dourado é a ação
   principal. A cor nunca é o único sinal.
5. **Uma ação dourada por zona** (`.btn`): a que a pessoa veio fazer. As outras
   usam `.btn-secondary`; as pequenas, dentro de uma linha, são texto.
6. **Três tamanhos de título** no computador: página 26 px, zona 18 px, cartão
   14 px. No telemóvel mandam os estilos `ph-`.
7. **Nada abaixo de 12 px**, incluindo etiquetas, eixos e notas. Exceções: o
   desenho dos relatórios, que muda de escala, e as capas de livros.
8. **O caminho mais usado tem o menor número de passos.** Registar uma despesa é
   valor, categoria, guardar. No computador, a tecla N abre o registo rápido.
9. **Os valores de partida são os prováveis.** Um orçamento mensal começa no dia
   1, a conta é a preferida, a data é hoje. Tudo se pode mudar.
10. **Guardar responde sempre no mesmo sítio:** confirmação no topo e campos
    limpos para o próximo (`RetryableForm`). O que só se faz uma vez, como pagar
    uma conta, fica fechado (`once`). Um erro mantém o que foi escrito.
11. **Uma palavra por ideia, em todas as línguas.** Em português: movimento (não
    transação), objetivo, orçamento. Frases que servem para rato e dedo dizem
    "escolhe", não "toca" nem "clica".
12. **O telemóvel não é o computador apertado.** Uma lista é uma linha por coisa,
    sem cartões dentro de cartões nem a mesma lista duas vezes. Os botões têm pelo
    menos 44 px. O que é só do telemóvel fica abaixo de 768 px.
13. **Cada campo tem o nome sempre à vista**, por cima. O texto cinzento dentro
    do campo é só um exemplo e desaparece quando se escreve.
14. **Texto lê-se em todos os temas:** contraste de 4,5 ou mais. Palavras na cor
    principal usam `--accent-text`; botões e linhas usam `--accent`.

15. **Anular em vez de perguntar**, quando se apaga uma só coisa e ela pode voltar
    exatamente como estava. O que não tem volta (apagar a conta, vários de uma vez)
    continua a pedir confirmação.
16. **Um botão "Guardar" só fica dourado quando há algo por guardar** (`SaveButton`).

## O que não fazemos

Sequências de dias, pontos, medalhas, ameaças de perda, urgência falsa nem
estatísticas de quem usa a app. A app ajuda a decidir e deixa a pessoa ir embora.

## Antes de dar por feito

Ver a 375, 768 e 1280 px, em português e noutra língua, no tema escuro e no
claro, com dados e sem dados. Nenhum ecrã pode andar para o lado.
