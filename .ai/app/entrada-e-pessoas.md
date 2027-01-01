# App · Entrada, contas de pessoas e segurança

Quem pode entrar, e a garantia de que cada pessoa só vê o que é seu.

## Onde está

- **Ecrãs:** `src/app/login/page.tsx`, `src/app/(app)/settings/page.tsx`, `src/components/QrSignIn.tsx`
- **Regras:** `src/proxy.ts`, `src/lib/auth.ts`, `src/lib/accounts/`, `src/actions/auth.ts`, `src/actions/session.ts`, `src/db/client.ts`

## O que não se pode partir

- A base de dados separa as pessoas. A app não se pode ligar como administrador.
- Uma função exportada de um ficheiro `"use server"` pode ser chamada por qualquer pessoa.
- Um segredo em falta para o site; não tem valor de reserva.
- Há limites de tentativas e de contas novas (`src/lib/accounts/limits.ts`).
- Nada de uma pessoa fica em memória partilhada do servidor.
- Apagar a conta apaga mesmo.

## O que o dono decidiu

Vê o estado em cada ficheiro: uma pendente ainda não é regra.

- [Investimentos só na conta do dono](../decisoes/2026-10-30-investimentos-so-na-conta-do-dono.md)

## Erros que já aconteceram

- [Uma gravação em várias ligações](../licoes/2026-12-23-gravacao-em-varias-ligacoes.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "Every person's rows", "Every export", "A missing secret".

## Se mudares algo aqui, revê

Privacidade, app Android (usa a mesma sessão), [entrada com Google](../../docs/LOGIN_GOOGLE.md) e [com QR](../../docs/ENTRAR_COM_QR.md).
