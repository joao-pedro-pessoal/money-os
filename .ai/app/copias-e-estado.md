# App · Cópias, estado do serviço e opiniões

A cópia de cada pessoa, a cópia de todo o serviço, a página de estado e as mensagens recebidas.

## Onde está

- **Ecrãs:** `src/app/(app)/settings/data/page.tsx`, `src/app/(app)/service/page.tsx`, `src/app/(app)/feedback/page.tsx`
- **Regras:** `src/lib/backup/`, `src/actions/export.ts`, `src/actions/backupService.ts`, `src/actions/serviceStatus.ts`, `src/actions/feedback.ts`, `scripts/service-backup.ts`

## O que não se pode partir

- Um restauro é inteiro ou não acontece. Nunca apaga antes de saber que consegue repor.
- Uma tabela nova com dados de pessoas entra na cópia. Há um teste que o verifica.
- O que vem num ficheiro fica sempre de quem restaura.
- A página de estado abre mesmo com algo avariado, e diz "não se conseguiu ler".
- Os registos de falhas não levam valores, mensagens nem nomes.
- Só o dono lê as opiniões, e só nessa página.

## Erros que já aconteceram

- [Migração escrita à mão](../licoes/2026-09-10-migracao-escrita-a-mao.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "The owner's status page", "Every person's rows".

## Se mudares algo aqui, revê

[Cópias e falhas](../areas/4-operacoes-legal/copias-e-falhas.md), Privacidade e exemplos.
