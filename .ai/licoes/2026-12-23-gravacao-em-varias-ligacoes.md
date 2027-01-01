---
tipo: licao
estado: ativa
data: 2026-12-23
registado_por: claude
fonte: "PR 6, commit 57f98a4; TAREFAS.md, F43"
areas: [engenharia]
afeta: [src/db/client.ts]
protegido_por: src/db/__tests__/transaction-connection.test.ts
---
# Na versão compilada, uma gravação usava várias ligações à base

**Sintoma:** com vários pedidos ao mesmo tempo, as respostas ficavam presas.
**Causa:** o drizzle reconhece a ligação pelo nome da classe, e a compilação apaga esse nome.
**Evitar:** verificar gravações com `next build`, não só com `next dev`.
