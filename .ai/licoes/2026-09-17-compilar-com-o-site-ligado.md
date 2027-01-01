---
tipo: licao
estado: ativa
data: 2026-09-17
registado_por: claude
fonte: "guia técnico, \"Verify before saying it works\""
areas: [engenharia]
afeta: []
---
# Compilar com o site de casa ligado deixou-o sem estilos

**Sintoma:** a página abre sem estilos e com erros 404.
**Causa:** `next build` troca os ficheiros que o servidor ligado ainda usa.
**Evitar:** parar o site, compilar, voltar a ligá-lo e confirmar os estilos.
