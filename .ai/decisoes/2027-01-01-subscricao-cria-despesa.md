---
tipo: decisao
estado: ativa
forca: obrigatoria
data: 2027-01-01
dito_por: dono
registado_por: claude
fonte: "chat do projeto, 01/01/2027, sobre a regra \"uma subscrição propõe a despesa, mas nunca a cria sozinha\": \"tenta fazer isso de forma automatica\""
areas: [produto, engenharia]
afeta: [src/lib/accounting/subscriptions.ts, src/actions/subscriptions.ts]
substitui: 2026-09-17-subscricao-propoe
---
# A despesa de uma subscrição é registada automaticamente

**Até estar feito,** a app continua a propor a despesa e a esperar pela resposta da pessoa.
A forma de o fazer ainda não foi escolhida pelo dono.

**Risco técnico, visto por um assistente:** a mesma cobrança também chega pelo banco ou por
importação. Ver "A forecast proposes", no guia técnico, para não a contar duas vezes.
