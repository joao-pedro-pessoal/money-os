---
tipo: licao
estado: ativa
data: 2026-09-13
registado_por: claude
fonte: "guia técnico, \"A phone on the Wi-Fi is not a secure context\""
areas: [engenharia]
afeta: [src/lib/money/quickEntryId.ts, src/lib/hash/sha256.ts, src/components/copyText.ts]
---
# Formulários funcionavam no PC e falhavam no telemóvel

**Sintoma:** registo rápido, importações e botões de copiar falhavam só no telemóvel.
**Causa:** em http fora de `localhost`, o browser retira `crypto.randomUUID`, `crypto.subtle` e `navigator.clipboard`.
**Evitar:** usar as funções do projeto e testar no endereço do telemóvel.
