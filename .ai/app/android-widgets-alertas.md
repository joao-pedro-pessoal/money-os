# App · App Android, widgets e alertas

A app Android abre o site e junta widgets, atalhos, registo rápido e notificações.

## Onde está

- **Ecrãs:** `android-shell/app/src/`, `src/app/(app)/settings/phone/page.tsx`
- **Regras:** `src/app/api/widget/route.ts`, `src/app/api/alerts/route.ts`, `src/lib/widgets/`, `src/lib/alerts/rules.ts`, `src/actions/alerts.ts`

## O que não se pode partir

- Um widget mostra o que a página mostra. Não faz contas suas.
- Diz quando falta algo no total e a que horas foi lido.
- O que avisa decide-se no site. Nunca se junta uma regra em Java.
- Sem ligação há silêncio, não um aviso antigo.
- Um widget não grava nada: abre o formulário do site.
- "Esconder valores" tem de apanhar todos os valores.

## O que o dono decidiu

Vê o estado em cada ficheiro: uma pendente ainda não é regra.

- [Maquete antes do ecrã](../decisoes/2026-12-21-maquete-antes-do-ecra.md)

## Erros que já aconteceram

- [Telemóvel no Wi-Fi](../licoes/2026-09-13-telemovel-no-wifi.md)

## Para saber mais

No [guia técnico](../guia-tecnico.md): "A widget shows what a page shows", "Phone alerts", "A phone on the Wi-Fi".

## Se mudares algo aqui, revê

Versão em `android-shell/app/build.gradle`, imagens em `android-shell/previews/`, [guia da app](../../docs/APP_ANDROID.md) e [Google Play](../areas/4-operacoes-legal/google-play.md).
