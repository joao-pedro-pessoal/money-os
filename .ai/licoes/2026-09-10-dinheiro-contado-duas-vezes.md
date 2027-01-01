---
tipo: licao
estado: ativa
data: 2026-09-10
registado_por: claude
fonte: "guia técnico, \"Double counting is the recurring bug\""
areas: [engenharia]
afeta: [src/lib/accounting/networth.ts]
---
# O mesmo dinheiro foi contado duas vezes, em nove ocasiões

**Sintoma:** um total maior do que o dinheiro que existe.
**Causa:** o mesmo euro chega por vários caminhos: saldo, corretora, posição ou objetivo.
**Evitar:** antes de somar, ver que outro total já o inclui.
