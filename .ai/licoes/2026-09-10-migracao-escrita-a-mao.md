---
tipo: licao
estado: ativa
data: 2026-09-10
registado_por: claude
fonte: "guia técnico, \"Never hand-write a migration\""
areas: [engenharia]
afeta: [drizzle/, src/db/schema.ts]
protegido_por: src/lib/__tests__/migrations.test.ts
---
# Uma migração escrita à mão foi ignorada sem aviso

**Sintoma:** a app falha com "column does not exist", como se fosse um erro do código.
**Causa:** o ficheiro `.sql` não estava em `drizzle/meta/_journal.json`.
**Evitar:** gerar sempre com `npm run db:generate`.
