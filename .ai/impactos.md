# Se mudares isto, revê aquilo

Consulta esta tabela antes de acabar uma tarefa. No pull request, diz o que reviste. Se uma
mudança estragou alguma coisa que não está aqui, acrescenta uma linha.

| Se mudares… | Revê… |
| --- | --- |
| As tabelas da base (`src/db/schema.ts`) | Migração gerada, regra de acesso por pessoa, cópia de segurança (`src/lib/backup/index.ts` e `src/actions/backupTables.ts`) e exemplos (`src/lib/demo/data.ts`). **A base publicada é atualizada à parte: avisa o dono** |
| Como se calcula um total (`src/lib/accounting/`, `src/lib/portfolio/`) | Início, página do tema, relatórios e PDF, widgets (`src/app/api/widget/route.ts`), alertas |
| Um fornecedor, um cookie ou um dado guardado sobre alguém | Privacidade e Termos, nas línguas todas (`src/lib/legal/documents.ts`). **Pede autorização ao dono** |
| Um texto visível | Os catálogos em `src/lib/i18n/full/`, com as mesmas chaves |
| O que só o dono vê (`src/lib/release/edition.ts`, `src/actions/releaseEdition.ts`) | Menus, páginas, ações, relatórios, widgets e alertas, com a conta do dono e com outra |
| Um ecrã principal | Imagens de `public/welcome/`, ficha da loja (`docs/play-store/`) e vídeos |
| A app Android ou um widget | Versão e código em `android-shell/app/build.gradle`, imagens de exemplo e `docs/APP_ANDROID.md` |
