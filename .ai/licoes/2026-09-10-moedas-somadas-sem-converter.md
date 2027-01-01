---
tipo: licao
estado: ativa
data: 2026-09-10
registado_por: claude
fonte: "guia técnico, \"Never add two amounts without converting first\""
areas: [engenharia]
afeta: [src/lib/fx/index.ts]
---
# Valores em moedas diferentes foram somados sem converter

**Sintoma:** um total que não está em moeda nenhuma, com o símbolo da página.
**Causa:** somar a coluna do valor sem olhar para a da moeda.
**Evitar:** converter primeiro; sem câmbio, deixar de fora e dizê-lo.
