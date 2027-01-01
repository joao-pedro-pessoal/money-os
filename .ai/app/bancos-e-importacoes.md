# App · Bancos e importações

Movimentos que não são escritos à mão: ligação ao banco, ficheiros CSV e arrumação por nome.

## Onde está

- **Ecrãs:** `src/app/(app)/import/page.tsx`, `src/app/(app)/import/bank/page.tsx`, `src/app/(app)/transactions/tidy/page.tsx`
- **Regras:** `src/lib/banking/`, `src/lib/csv/`, `src/actions/banking.ts`, `src/actions/bankingImport.ts`, `src/actions/tidy.ts`, `src/actions/importService.ts`

## O que não se pode partir

- A ligação ao banco está desligada por omissão e é só para o dono (`src/lib/banking/config.ts`).
- Só leitura: nada paga nem transfere.
- Importar duas vezes não repete. Duas compras iguais no mesmo ficheiro são duas.
- Um movimento duvidoso espera pela pessoa.
- Anular uma importação devolve a cada conta o que era dela.
- O que o relatório diz que consegue ler, o importador lê.

## O que o dono decidiu

Vê o estado em cada ficheiro: uma pendente ainda não é regra.

- [Banco só para o dono](../decisoes/2026-12-21-banco-so-para-o-dono.md)
- [Trade Republic só por CSV](../decisoes/2026-12-21-trade-republic-so-csv.md)
- [A despesa de uma subscrição é automática](../decisoes/2027-01-01-subscricao-cria-despesa.md), ainda por fazer

## Erros que já aconteceram

- [O mesmo dinheiro contado duas vezes](../licoes/2026-09-10-dinheiro-contado-duas-vezes.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "A forecast proposes", "A second definition", "Trade Republic".

## Se mudares algo aqui, revê

Privacidade, saldos, subscrições e a [análise do Open Banking](../../docs/OPEN_BANKING.md).
