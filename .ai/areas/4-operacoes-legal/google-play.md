# Operações e legal · Google Play

O guia passo a passo é o [PLAY_STORE.md](../../../docs/PLAY_STORE.md). O que falta fazer está no
[TAREFAS.md](../../../TAREFAS.md), em F19 e R01 a R09.

## Quando é preciso uma versão nova da app

| Mudou… | Precisa de versão nova? |
| --- | --- |
| Uma página do site | Não. A app abre o site |
| Widgets, atalhos, notificações, entrada com Google na app | Sim |
| O endereço do site | Sim |

## Versão nova

1. Engenharia sobe o código e a versão em `android-shell/app/build.gradle`.
2. Publica-se primeiro o site, se a app precisar de algo novo dele.
3. O dono corre `CRIAR_APP_PLAY_STORE.cmd` e envia o ficheiro na Play Console.

A chave de envio é do dono. Um assistente nunca a cria, lê ou usa.

## Teste fechado

- Antes de convidar: [PREPARAR_TESTE_FECHADO.md](../../../docs/PREPARAR_TESTE_FECHADO.md).
- Contar os 14 dias seguidos só com o número mínimo de inscritos que a Google pede.
- Guardar o que as pessoas disseram e o que mudou: a Google pergunta. Ver
  [erros e opiniões](../5-suporte/erros-e-opinioes.md).

## Cuidado com

- As regras da Google mudam. Confirma na página oficial, na altura, e escreve a data.
- Uma app publicada como gratuita não pode passar a paga. O preço decide-se antes.
- As respostas do formulário de dados têm de bater certo com a [Privacidade](privacidade-e-custos.md).
