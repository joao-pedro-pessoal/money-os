# App · Investimentos e corretoras

A carteira, as corretoras, os dividendos e o histórico de negociações. Nas contas de outras pessoas não aparece.

## Onde está

- **Ecrãs:** `src/app/(app)/investments/`, `src/app/(app)/positions/page.tsx`, `src/app/(app)/connections/page.tsx`
- **Regras:** `src/lib/portfolio/`, `src/lib/trading/`, `src/lib/quotes/`, `src/lib/connectors/`, `src/actions/investments.ts`, `src/actions/connections.ts`

## O que não se pode partir

- As ligações só leem. Nenhuma pode comprar, vender ou levantar.
- Cada conta tem uma só fonte para as posições e uma só para cada tipo de rendimento.
- Um preço sem moeda, antigo ou de outra bolsa é recusado.
- O ganho não realizado vem de `portfolioSummary`; o realizado, de `realisedTradeTotal`.
- Um custo desconhecido mostra-se como desconhecido.
- Uma resposta de erro de uma corretora nunca pode parecer uma conta vazia.
- As chaves ficam cifradas e a `ENCRYPTION_KEY` não sai do PC do dono.

## O que o dono decidiu

Vê o estado em cada ficheiro: uma pendente ainda não é regra.

- [Investimentos só na conta do dono](../decisoes/2026-10-30-investimentos-so-na-conta-do-dono.md)
- [Trade Republic só por CSV](../decisoes/2026-12-21-trade-republic-so-csv.md)

## Erros que já aconteceram

- [O mesmo dinheiro contado duas vezes](../licoes/2026-09-10-dinheiro-contado-duas-vezes.md)
- [Zero em vez de falta](../licoes/2026-09-10-zero-em-vez-de-falta.md)
- [Moedas somadas sem converter](../licoes/2026-09-10-moedas-somadas-sem-converter.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "Holdings", "Dividends", "External prices", "Adding a platform" e a secção de cada corretora.

## Se mudares algo aqui, revê

Início, relatórios, widgets, `npm run audit` e a separação de edições (`src/lib/release/edition.ts`).
