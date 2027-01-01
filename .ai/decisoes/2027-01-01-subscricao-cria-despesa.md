---
tipo: decisao
estado: ativa
forca: obrigatoria
data: 2027-01-01
dito_por: dono
registado_por: claude
fonte: "chat do projeto, 01/01/2027, sobre a regra \"uma subscrição propõe a despesa, mas nunca a cria sozinha\": \"tenta fazer isso de forma automatica\""
areas: [produto, engenharia]
afeta: [src/lib/accounting/subscriptionCharges.ts, src/actions/automaticCharges.ts, src/actions/chargeLedger.ts]
substitui: 2026-09-17-subscricao-propoe
---
# A despesa de uma subscrição é registada automaticamente

Feito no F53 (PR 20), cuja publicação o dono aprovou por cartão no mesmo dia. Cada pessoa pode desligar
em Subscrições, e os casos com dúvida continuam a ser perguntados.

As regras para não contar a mesma cobrança duas vezes foram escolhidas por um assistente. Estão em
"A forecast proposes", no guia técnico.
