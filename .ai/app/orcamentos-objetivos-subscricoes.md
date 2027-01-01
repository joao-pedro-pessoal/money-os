# App · Orçamentos, objetivos e contas a pagar

O que está limitado, guardado ou comprometido: orçamentos, objetivos, subscrições, a receber e dívidas.

## Onde está

- **Ecrãs:** `src/app/(app)/budgets/page.tsx`, `src/app/(app)/buckets/page.tsx`, `src/app/(app)/subscriptions/page.tsx`, `src/app/(app)/expected/page.tsx`, `src/app/(app)/liabilities/page.tsx`
- **Regras:** `src/lib/accounting/envelopes.ts`, `src/lib/accounting/subscriptions.ts`, `src/lib/accounting/distribute.ts`, `src/lib/accounting/expected.ts`, `src/lib/money/refund.ts`

## O que não se pode partir

- Uma previsão propõe; só a resposta da pessoa escreve. As subscrições são a exceção: a despesa regista-se
  sozinha por `settleCharges`, e nunca por outro caminho, para não contar duas vezes. Ver o guia.
- Guardar dinheiro num objetivo não muda o saldo da conta.
- O gasto soma-se com `spentBy`, para os reembolsos descontarem.
- Repartir um total não pode dar mais um cêntimo do que havia.
- Os dias contam-se pelo calendário, por causa da mudança da hora.

## O que o dono decidiu

Vê o estado em cada ficheiro: uma pendente ainda não é regra.

- [A despesa de uma subscrição é automática](../decisoes/2027-01-01-subscricao-cria-despesa.md)
- [Reembolso desconta na categoria](../decisoes/2026-12-31-reembolso-desconta-na-categoria.md)
- [O que ficou adiado](../decisoes/2026-12-23-adiado-para-depois-do-teste.md)

## Erros que já aconteceram

- [Dinheiro livre com quatro cálculos](../licoes/2026-09-10-dinheiro-livre-com-quatro-contas.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "A forecast proposes", "Rounding each share", "Count calendar days".

## Se mudares algo aqui, revê

Início ("Ainda podes gastar"), alertas, widgets, calendário e fecho do mês.
