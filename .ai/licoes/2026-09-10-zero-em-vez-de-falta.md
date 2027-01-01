---
tipo: licao
estado: ativa
data: 2026-09-10
registado_por: claude
fonte: "guia técnico, \"Zero is not a measurement\""
areas: [engenharia]
afeta: [src/lib/portfolio, src/lib/quotes]
---
# Um preço em falta aparecia como zero

**Sintoma:** ganhos de +0,00 e saldos de 0,00 em posições com valor.
**Causa:** a falta de preço ou de câmbio era tratada como zero.
**Evitar:** guardar a falta como `null` e mostrá-la; nunca `?? 0`.
