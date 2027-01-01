# Decisões do dono

Um ficheiro por decisão, com o nome `AAAA-MM-DD-assunto.md`. Só entra aqui o que o dono disse ou
escolheu. As sugestões dos assistentes ficam no `TAREFAS.md` ou no pull request.

Cada ficheiro começa assim:

    ---
    tipo: decisao
    estado: pendente         # pendente | ativa | substituida
    forca: obrigatoria       # obrigatoria | pede-autorizacao | preferencia
    data: AAAA-MM-DD
    dito_por: dono
    registado_por: claude    # o assistente que escreveu
    fonte: onde e quando o disse, com as palavras originais se possível
    areas: [engenharia]      # produto | engenharia | crescimento | operacoes | suporte
    afeta: [caminho/do/ficheiro]
    substitui: AAAA-MM-DD-outra-decisao    # só se houver
    ---
    # A decisão numa frase

    O que muda na prática, em poucas linhas.

- `pendente`: um assistente leu isto numa conversa ou num documento. Na dúvida, pergunta.
- `ativa`: o dono escolheu ou aprovou o registo. Só o dono faz passar uma pendente a ativa.
- Quando uma decisão muda, cria-se outra com `substitui`, e a antiga passa a `substituida`.
- Um pedido pontual não é uma regra.
- O repositório é público: nada de assuntos pessoais, planos de preços ou valores reais.

Ver as ativas: `grep -l "^estado: ativa" .ai/decisoes/2*.md`

## Registos

O estado lê-se em cada ficheiro.

| Decisão | Data |
| --- | --- |
| [O que se vê no ecrã só muda depois de o dono aprovar uma maquete](2026-12-21-maquete-antes-do-ecra.md) | 2026-12-21 |
| [Publicar ou juntar ao main precisa do sim do dono, de cada vez](2026-10-07-publicar-com-autorizacao.md) | 2026-10-07 |
| [Perguntar antes de mudar dependências, estrutura ou forma de guardar dados](2026-12-21-perguntar-antes-da-estrutura.md) | 2026-12-21 |
| [Os investimentos aparecem só na conta do dono](2026-10-30-investimentos-so-na-conta-do-dono.md) | 2026-10-30 |
| [O lançamento é em inglês, com o português como segunda língua revista](2026-10-30-lancamento-em-ingles.md) | 2026-10-30 |
| [A Trade Republic liga-se só por ficheiro CSV](2026-12-21-trade-republic-so-csv.md) | 2026-12-21 |
| [Uma subscrição propõe a despesa e nunca a cria sozinha](2026-09-17-subscricao-propoe.md) | 2026-09-17 |
| [A despesa de uma subscrição é registada automaticamente](2027-01-01-subscricao-cria-despesa.md) | 2027-01-01 |
| [Um reembolso desconta na categoria da compra e não conta como receita](2026-12-31-reembolso-desconta-na-categoria.md) | 2026-12-31 |
| [A ligação ao banco é só para o dono, por agora](2026-12-21-banco-so-para-o-dono.md) | 2026-12-21 |
| [Medir o regresso das pessoas, o nome na loja e o cartão de crédito ficam para depois](2026-12-23-adiado-para-depois-do-teste.md) | 2026-12-23 |
| [Os vídeos usam só dados inventados e nada vai para serviços externos](2026-12-21-videos-com-dados-inventados.md) | 2026-12-21 |
| [O trabalho divide-se por áreas, como numa empresa](2027-01-01-trabalho-por-areas.md) | 2027-01-01 |
