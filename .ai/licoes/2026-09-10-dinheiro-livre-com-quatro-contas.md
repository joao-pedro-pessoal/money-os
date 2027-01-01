---
tipo: licao
estado: ativa
data: 2026-09-10
registado_por: claude
fonte: "guia técnico, \"A second definition is worse than a wrong one\""
areas: [engenharia]
afeta: [src/lib/accounting/unallocated.ts]
---
# O dinheiro livre tinha quatro cálculos, três deles errados

**Sintoma:** a mesma conta mostrava mais dinheiro livre do que saldo.
**Causa:** vários ecrãs calculavam o valor por conta própria.
**Evitar:** usar `accountFreeCash`; antes de calcular, procurar a função na tabela dos arbiters.
