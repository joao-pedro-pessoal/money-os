# App · Contas e movimentos

As contas da pessoa e tudo o que entra, sai ou passa de uma para outra.

## Onde está

- **Ecrãs:** `src/app/(app)/accounts/page.tsx`, `src/app/(app)/transactions/page.tsx`, `src/components/QuickEntry.tsx`
- **Regras:** `src/lib/accounting/unallocated.ts`, `src/lib/accounting/balanceScope.ts`, `src/lib/money/manualEntry.ts`, `src/actions/accounts.ts`, `src/actions/transactions.ts`

## O que não se pode partir

- Uma transferência entre contas próprias nunca é receita nem despesa.
- Um movimento fica na moeda da sua conta.
- Repetir o mesmo pedido não pode criar um segundo movimento.
- O dinheiro livre vem de `accountFreeCash`.
- Apagar espera 7 segundos; "Anular" não toca em nada.
- Um extrato importado só como histórico nunca mexe no saldo (`src/actions/importBalance.ts`).

## O que o dono decidiu

Vê o estado em cada ficheiro: uma pendente ainda não é regra.

- [Maquete antes do ecrã](../decisoes/2026-12-21-maquete-antes-do-ecra.md)

## Erros que já aconteceram

- [Dinheiro livre com quatro cálculos](../licoes/2026-09-10-dinheiro-livre-com-quatro-contas.md)
- [Moedas somadas sem converter](../licoes/2026-09-10-moedas-somadas-sem-converter.md)
- [Telemóvel no Wi-Fi](../licoes/2026-09-13-telemovel-no-wifi.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "Transfers and reservations", "Deleting one movement waits", "Never add two amounts".

## Se mudares algo aqui, revê

Início, orçamentos, análise, relatórios, calendário e widgets.
