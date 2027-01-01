# App · Análise e relatórios

Para onde foi o dinheiro: gastos, mês fechado, relatórios, PDF e CSV.

## Onde está

- **Ecrãs:** `src/app/(app)/analytics/`, `src/app/(app)/statistics/page.tsx`, `src/app/api/report/pdf/route.ts`
- **Regras:** `src/lib/reports/`, `src/lib/spending/`, `src/lib/stats/`, `src/actions/reports.ts`, `src/actions/spending.ts`

## O que não se pode partir

- O relatório usa as mesmas funções das páginas. Ecrã, CSV e PDF dizem o mesmo.
- Transferências ficam de fora; reembolsos descontam.
- Um período a meio é comparado com a mesma parte do anterior, ou diz que está a meio.
- Só uma linha que desconta depósitos se compara com um índice.
- Uma categoria pode acabar um mês abaixo de zero; o gráfico não pode partir.
- Um CSV não pode levar fórmulas que o Excel execute (`src/lib/csv/formula.ts`).

## O que o dono decidiu

Vê o estado em cada ficheiro: uma pendente ainda não é regra.

- [Reembolso desconta na categoria](../decisoes/2026-12-31-reembolso-desconta-na-categoria.md)

## Erros que já aconteceram

- [Moedas somadas sem converter](../licoes/2026-09-10-moedas-somadas-sem-converter.md)
- [Zero em vez de falta](../licoes/2026-09-10-zero-em-vez-de-falta.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "Only a time-weighted line", "A label has to know", "Count calendar days".

## Se mudares algo aqui, revê

Textos nas línguas todas, fontes do PDF em `assets/fonts` e limites em `src/actions/reportLimits.ts`.
