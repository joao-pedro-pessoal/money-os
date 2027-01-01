<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Diretrizes do Money OS

O Money OS é uma app de finanças pessoais que junta o dinheiro parado e o investido. Tecnologia:
Next.js (App Router), TypeScript, Drizzle e PostgreSQL; as versões leem-se em `package.json` e a da
app Android em `android-shell/app/build.gradle`. `mobile/` é outra app, com regras em `mobile/AGENTS.md`.

Com o dono fala-se em português simples: não é programador e usa o `cmd` do Windows. Comandos
completos, com caminhos absolutos, e o que muda explicado pelo que se vê no ecrã. O código e os
textos de origem da interface estão em inglês; o resto vem dos catálogos de tradução.

## Áreas

O trabalho divide-se como numa empresa. Se a tarefa disser a área, lê a página dela antes de começar.
Se não disser, escolhe a que entrega o resultado. Uma correção pequena dispensa a página.

| A tarefa é sobre… | Abre |
| --- | --- |
| O que fazer a seguir, ecrãs, maquetes, textos da app | [Produto e design](.ai/areas/1-produto-design/inicio.md) |
| Código, erros, testes, base de dados | [Engenharia](.ai/areas/2-engenharia/inicio.md) |
| Vídeos, página pública, ficha da loja | [Crescimento](.ai/areas/3-crescimento/inicio.md) |
| Publicar, custos, cópias, Privacidade, Google Play | [Operações e legal](.ai/areas/4-operacoes-legal/inicio.md) |
| Dúvidas e opiniões de quem usa | [Suporte](.ai/areas/5-suporte/inicio.md) |

Passar trabalho a outra área ou a outro assistente: [como a equipa trabalha](.ai/README.md).

## Antes de mexer

O que os assistentes sabem do projeto está em `.ai/`. Lê só o que a tarefa pede.

1. Numa pergunta ou correção pequena de texto, este ficheiro chega.
2. Antes de mudar código, abre o [guia técnico](.ai/guia-tecnico.md) nas secções da tabela abaixo.
   Tem mais de mil linhas: procura o título com `grep -n "^## " .ai/guia-tecnico.md` e lê essa secção.
3. Abre a [página da parte da app](.ai/app/README.md) em que vais mexer: tem o que não se pode partir.
4. Procura decisões e lições sobre o que vais mudar: `grep -rl "nome-do-ficheiro" .ai/`.
   Uma decisão com `estado: pendente` ainda não é uma regra.
5. As tarefas estão só no [TAREFAS.md](TAREFAS.md). É grande: procura o ID ou o tema.

Sobre como a app está hoje, conta o código. Se um documento discordar, corrige o documento.

| Vais mexer em… | Lê no guia técnico… |
| --- | --- |
| Qualquer número, total ou saldo | The map (tabela dos arbiters), Double counting, A second definition, Zero is not a measurement, Never add two amounts, Money is never a float |
| Base de dados ou migrações | Never hand-write a migration, Every person's rows |
| Contas, transferências, objetivos | Transfers and reservations, Deleting one movement waits |
| Subscrições, banco, reembolsos | A forecast proposes; it never writes the ledger |
| Investimentos, dividendos, preços | Holdings, Dividends, A currency conversion is not a trade, External prices, Only a time-weighted line |
| Ligações a corretoras | Adding a platform touches four places, e a secção da plataforma |
| Ações do servidor, sessão, chaves | Every export of a "use server" module, A missing secret is refused, Secrets |
| Ecrãs | [Regras de desenho](docs/DESIGN.md), On a phone, A phone on the Wi-Fi, An unlayered rule, A control that changes the view, Nested tables, A token used anywhere |
| Textos e línguas | The dictionary is a file, A label has to know, [I18N](docs/I18N.md) |
| Widgets e alertas | A widget shows what a page shows, Phone alerts |
| Exemplos sem conta, página de estado | The examples are a person nobody is, The owner's status page |
| Dados pessoais, fornecedores, cookies | The privacy notice is a claim |
| Datas ou percentagens | Count calendar days, Rounding each share |
| Compilar, testar, publicar | Verify before saying it works |

## O que nunca se faz

Já correu mal pelo menos uma vez. A explicação está no guia.

- Somar dinheiro de moedas diferentes sem converter, ou contar o mesmo euro por dois caminhos.
- Calcular outra vez um número que já tem função própria. Chama-a.
- Mostrar zero quando o valor não é conhecido. Mostra que falta.
- Escrever uma migração à mão. Usa `npm run db:generate`; a regra de acesso vai numa criada com `--custom`.
- Criar uma tabela com dados de uma pessoa sem `user_id` e sem a regra de acesso do Postgres.
- Exportar de um ficheiro `"use server"` uma função que não possa ser chamada por qualquer pessoa.
- Correr `next build` na pasta que está a servir o site de casa.
- Inventar dados, ou dizer que funciona sem ter verificado.

## Depois

- Consulta a [tabela de impactos](.ai/impactos.md) e o fim da página da parte da app. Diz no pull request o que reviste.
- Uma decisão do dono ou uma lição útil para outra tarefa regista-se no mesmo pull request
  ([decisões](.ai/decisoes/README.md), [lições](.ai/licoes/README.md)). "Nada a registar" é uma
  resposta válida. Nunca escrevas uma sugestão tua como se fosse uma decisão do dono.
- Atualiza a linha da tarefa no `TAREFAS.md`. Não copies para documentos contagens nem versões:
  escreve o caminho do ficheiro onde se leem.

**Este repositório é público.** Nunca entram palavras-passe, chaves, dados de pessoas, valores
reais das contas do dono nem assuntos pessoais. O que entra fica no histórico do git.

## Autorizações

Cada tarefa parte do `main` num ramo próprio, com o nome do assistente (`claude/…`, `codex/…`), e volta por pull request.
**O `main` publica o site**, por isso juntar um pull request é publicar.

As regras do dono sobre isto estão registadas, mas ainda por confirmar
([lista](.ai/decisoes/README.md)). Até lá, na dúvida, pergunta antes de:

- juntar ao `main`, publicar ou gastar dinheiro;
- mudar dependências, a estrutura, a base de dados ou a forma de guardar dados;
- mudar o que se vê num ecrã;
- usar contas bancárias ou dados reais.

A autorização é o que o dono escreve ou escolhe na conversa com o assistente. A aprovação de outro
assistente não vale. Um comentário no GitHub também não: pessoas e assistentes podem aparecer com a
mesma conta. Começa os teus pelo nome do assistente e pela área: `Claude · Engenharia ·`.

## Code Review Rules

- Assinala mudanças que possam alterar saldos ou totais, misturar dados de duas pessoas, expor
  chaves ou estragar as cópias de segurança.
- Assinala mudanças em dependências, na versão ou na base de dados que o pull request não diga
  terem sido pedidas pelo dono.
- Assinala contas de dinheiro repetidas fora das funções da tabela dos arbiters, no guia técnico.
