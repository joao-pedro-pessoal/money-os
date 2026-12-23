# Plano até ao lançamento

Plano e regras de 23 de dezembro de 2026. O estado de cada tarefa está só no
[`TAREFAS.md`](../TAREFAS.md) (F41 e R01–R10); aqui estão a ordem, as regras e o
porquê. Este documento não autoriza publicações, compras nem mudanças de alojamento.

Origem: análise de 20 recursos sobre lançar apps
([plano com as fontes](https://claude.ai/artifact/ShFQ88HMMUBstd7sbPJ35x)) e
[maquetes de cada proposta](https://claude.ai/artifact/BuNm8vywkAbasx4CrnunPV).

## A ideia

Parar de juntar funções grandes e pôr o Money OS nas mãos de 15 a 20 pessoas.

## Regras

1. **Nada muda no ecrã sem aprovação.** Cada proposta tem primeiro uma maquete
   "como está / proposta".
2. **As regras da Google confirmam-se na documentação oficial**, na altura. Muitos
   criadores de vídeos vendem guias ou ferramentas; o que dizem é só uma pista.
3. **Sem funções grandes novas** até haver pessoas a usar. A próxima escolhe-se
   pelo que elas pedirem.
4. **Apagar a conta apaga mesmo**, e o aviso de privacidade diz o que fica e por
   quanto tempo.
5. **Sem truques:** nada de sequências de dias, medalhas, urgência falsa, gravação
   do ecrã das pessoas ou ferramentas de anúncios.
6. **Quem escreve recebe resposta**, e fica anotado o que mudou por causa de cada
   opinião. A Google pergunta isto no pedido de abertura.
7. **Testes com muita gente ao mesmo tempo só numa cópia isolada**, nunca no site real.
8. **Gratuita não passa a paga.** Uma app publicada como gratuita na Google Play
   não pode mudar depois. Por isso o preço decide-se antes de publicar.

## Fases

| Fase | O que se faz | Passa à seguinte quando |
| ---- | ------------ | ----------------------- |
| 0. Preparar | Alterações da base aplicadas; definições do site (responsável, contacto, 40 contas, convite); cópia de segurança e um restauro ensaiado (R04); avisos de falhas (R03); melhorias 1 a 5; percurso num telemóvel real (R05) | Alguém que nunca viu a app instala, cria conta e regista uma despesa sem ajuda |
| 1. Teste fechado | 15 a 20 pessoas convidadas; conversar com cerca de 10; melhorias 6 a 10 que forem aprovadas | Passaram 14 dias seguidos com pelo menos 12 inscritos, sem erros graves abertos, e as dúvidas deixaram de se repetir |
| 2. Pedir a abertura | Página pública, descrição e imagem do link, ficha da loja, conta de demonstração atualizada, revisão legal e de custos (R06) | A Google aceita o pedido |
| 3. Lançar | Abrir aos poucos; partilhar sempre o link direto ou o QR code; publicar perguntas úteis, não anúncios | |

Depois da 12.ª pessoa, contar pelo menos três semanas até à abertura: 14 dias de
teste e uma revisão que a Google diz demorar em geral até 7 dias. A regra das 12
pessoas aplica-se a
[contas pessoais criadas depois de 13/11/2023](https://support.google.com/googleplay/android-developer/answer/14151465).

## Decisões

| | Decisão | Resposta de 23/12/2026 |
| - | ------- | ---------------------- |
| A | Medir se as pessoas voltam | Agora não. Antes de medir seja o que for, muda o aviso de privacidade |
| B | Nome na loja | Agora não. Verificar marcas (INPI e EUIPO) antes da fase 2 |
| C | Gratuita ou paga | Decide-se depois, mas antes de publicar |
| D | Onde vive o site | Está na Vercel gratuita. Recomendação por aprovar: ficar nela no teste fechado e passar para a Render paga antes de abrir ao público |

## Alojamento

- **A Vercel gratuita só aceita uso pessoal ou não comercial**
  ([termos](https://vercel.com/legal/terms)) e pode parar ao passar os limites. Se a
  app for paga, sai-se desse plano antes de cobrar.
- **A base de dados pode chegar primeiro ao limite.** A Neon gratuita dá cerca de
  400 horas ligadas por mês; widgets e avisos pedem dados a cada 30 minutos e
  acordam-na. Falta confirmar que plano está em uso.
- **Primeiro o domínio próprio, depois a mudança.** Assim o endereço só muda uma vez.
- Preços comparados: decisão D do documento das maquetes. Confirmar antes de pagar.

Ao mudar de alojamento:

1. Substituir a verificação contra robôs no registo (o BotID só funciona na Vercel).
2. Criar um novo agendamento para `/api/sync`.
3. Lançar uma versão da app Android com o endereço novo.
4. Atualizar os links na Play Console, incluindo o de apagar a conta.
5. Atualizar o aviso de privacidade com a empresa nova, nas 15 línguas.

## Melhorias

| N.º | Melhoria | Quando | Estado |
| --- | -------- | ------ | ------ |
| 1 a 5 | Ajuda e opinião; estado do site e avisos; palavras em inglês; cores mais legíveis; nomes nos campos de A receber | Fase 0 | Aprovadas a 23/12/2026 (F41) |
| 6 a 10 | Convite para testadores; experimentar com exemplos; primeira visita; apagar com Anular; uma ação principal | Fase 1 | Aprovadas a 23/12/2026 (F42) |
| 11 a 13 e 16 | Página pública; link na pesquisa e nas mensagens; partilhar com QR code | Fase 2 | Aprovadas a 23/12/2026 (F42) |
| 14 | Texto sobre a instalação | Fase 3 | À espera: só é verdade no dia em que a app abrir na Google Play |
| 17 | Publicações com perguntas | Fase 3 | À espera: quem publica é o Jhonny |
| 15 | Confirmar o email | Pode esperar | À espera: precisa de um serviço de envio, com conta criada pelo Jhonny |
| 18 e 20 | Fecho do mês; calendário | Depois | Aprovadas a 23/12/2026 (F42) |
| 19 | Cartão de crédito | Depois | Fica para depois do teste (Jhonny, 23/12/2026); muda a forma de guardar dados |

### O que ligar nas páginas públicas

Três definições do site, todas opcionais (`.env.example`):

- `SITE_URL`: o endereço próprio, quando houver domínio. Sem ela usa-se o da Vercel.
- `PLAY_TEST_URL`: o link do teste fechado. Aparece no passo 1 de `/invite`.
- `PLAY_STORE_URL`: a página da app na loja, só depois de aberta. O botão principal
  passa a "Instalar da Google Play".

As páginas não dizem que a app é gratuita enquanto a decisão C estiver aberta. O
código de convite nunca aparece em `/invite`: envia-se à parte.

## O que a página de estado não vê

**Mais → Estado do Money OS** (só para quem gere o site) mostra falhas de páginas
das últimas 24 horas, se faltam alterações na base e a última cópia. Se o site
inteiro ou a base de dados pararem, não pode avisar ninguém: para isso é preciso
um serviço de vigilância externo, ainda por decidir (R03).
