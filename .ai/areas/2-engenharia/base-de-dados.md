# Engenharia · Base de dados

**Mudar a base pede autorização ao dono.** Diz-lhe o que se acrescenta, porquê, e se algo se perde.

## Mudar tabelas

1. Lê no [guia técnico](../../guia-tecnico.md) "Never hand-write a migration" e "Every person's rows".
2. Muda `src/db/schema.ts` e corre `npm run db:generate`.
3. Uma tabela com dados de uma pessoa leva `userId: ownedBy()` e a regra de acesso numa migração
   própria, criada com `npm run db:generate -- --custom`. É o único SQL que se escreve à mão. O teste `src/lib/__tests__/row-security.test.ts` falha se faltar.
4. Junta a tabela à cópia de segurança (`src/lib/backup/index.ts` e `src/actions/backupTables.ts`) e,
   se tiver colunas obrigatórias, aos exemplos (`src/lib/demo/data.ts`).
5. Corre `npm run db:generate` outra vez: não pode haver alterações.

## Aplicar à base publicada

Juntar ao `main` publica o código, mas **não** muda a base. A base muda primeiro, pela mão do dono,
e só depois se publica. Os passos estão em [Publicar](../4-operacoes-legal/publicar.md).

Por isso, uma mudança deve deixar o site antigo a funcionar: acrescentar primeiro, retirar mais tarde.

## Nunca

- Editar uma migração que já foi aplicada.
- Ligar a app como administrador da base.
- Ler ou alterar dados de outras pessoas para diagnosticar um erro.
