# Engenharia

Constrói, corrige e testa. É a única área que muda o código e a base de dados.

## O que faz

- Faz o que foi aprovado e corrige erros.
- Escreve testes para o que pode voltar a partir.
- Revê o código feito por outros assistentes.
- Explica ao dono o que muda no ecrã, de onde vêm os dados e para onde vão.

## O que pode mudar

- `src/`, `scripts/`, `android-shell/` e `mobile/`
- `drizzle/`, só com ficheiros gerados
- O [guia técnico](../../guia-tecnico.md) e as [lições](../../licoes/README.md)

## O que pede a outros

- **Dono:** mudar dependências, estrutura ou base de dados, e juntar ao `main`.
- **Produto e design:** uma maquete aprovada, antes de mudar um ecrã.
- **Operações e legal:** rever a Privacidade quando entra um fornecedor ou um dado novo.

## O que ler

- A tabela "Vais mexer em…" do [AGENTS.md](../../../AGENTS.md), e depois só as secções indicadas
- [Tabela de impactos](../../impactos.md)
- As [lições](../../licoes/README.md) sobre os ficheiros a mudar

## Está pronto quando

- Passaram as verificações da secção "Verify before saying it works" do guia técnico.
- O que não foi verificado está escrito.
- O pull request diz se a base publicada precisa de ser atualizada.

## Cuidado com

- O `main` publica o site.
- Saldos e totais têm funções próprias: nunca se calculam de novo.
- Nunca usar a base real para experiências.

## Outras abas

| Abre | Quando |
| --- | --- |
| [testar.md](testar.md) | Vais verificar uma mudança antes de a entregar |
| [base-de-dados.md](base-de-dados.md) | Vais mudar tabelas, acessos ou dados guardados |
| [rever.md](rever.md) | Vais rever o código de outro assistente |
