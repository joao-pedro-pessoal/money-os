# Money OS — o que faz e o que falta

> **Tarefas e estado atual:** [TAREFAS.md](TAREFAS.md) é a lista única do projeto.
> Este ficheiro preserva o catálogo e notas históricas; datas, contagens e propostas antigas não definem o estado atual.

Estado a 5 de setembro de 2026. 2202 testes em 119 ficheiros, 40 migrations,
43 tabelas, 105 módulos de lógica, 32 módulos de acesso a dados, 34 páginas.

Este documento é para ti, não para mostrar a ninguém. Inclui as limitações e as
coisas que estão mal, porque a lista do que falta só é útil se for honesta.

> **Mantém isto atualizado.** Durante uma semana este ficheiro listou como
> pendentes o câmbio histórico e os preços automáticos, ambos já construídos —
> e isso levou a que fossem propostos outra vez como trabalho a fazer. Um
> documento que mente sobre o que está feito é pior do que não existir: manda-te
> resolver problemas resolvidos.

Para saber **como se usa** cada ecrã, o manual está dentro da app, em
`/manual`. Este ficheiro é o estado do projeto, não as instruções.

---

## O princípio que manda em tudo

A app separa **dinheiro garantido** de **dinheiro exposto ao mercado**, e nunca
os mistura num número só sem dizer.

Isto veio de uma coisa que disseste no início: *dinheiro investido não é
garantido*. Toda a arquitetura pende sobre isso. Por isso o menu tem uma secção
chamada "Não garantido", por isso o Net Worth mostra sempre a parte flutuante
entre parênteses, e por isso os investimentos vivem num módulo à parte da
contabilidade.

Nos cartões do painel, os parênteses passaram a mostrar o **ganho ou perda não
realizado** em vez da parte flutuante. A razão é prática: numa carteira toda
investida os dois números eram o mesmo, e `629,67 € (629,67 €)` não diz nada. O
que não é garantido continua lá, na linha por baixo, a âmbar — o princípio não
mudou, mudou onde está escrito.

O segundo princípio é derivado do primeiro: **o mesmo dinheiro nunca pode ser
contado duas vezes.** Isto falhou cinco vezes durante o desenvolvimento, sempre
de maneira diferente, e é a razão pela qual existe um único ficheiro
(`src/lib/accounting/networth.ts`) que define o que é património. Todas as
páginas leem de lá. Não há uma segunda fórmula em lado nenhum.

---

# PARTE 1 — O que a app já faz

## Contas

Contas bancárias, corretoras, exchanges, dinheiro físico. Cada uma tem a sua
própria moeda; só os totais somados é que são convertidos.

- **Reconciliação assistida.** Ao atualizares o saldo real, classificas a
  diferença: juros, receita, despesa, depósito, levantamento ou correção. A
  classificação tem consequências contabilísticas reais — não é só um registo.
  "Correção" é o caso "enganei-me a apontar", e não cria movimento nenhum.
- **Estados**: RECONCILED, STALE (saldo velho), OVERALLOCATED (prometeste a
  buckets mais do que tens).
- **Arquivar** preserva o histórico; **apagar** só é oferecido para contas
  a que nada aponta.
- **Limpeza de contas vazias.** Contas deixadas para trás por tentativas de
  ligação falhadas, listadas com nome e apagáveis em bloco. Uma conta só conta
  como vazia se não tiver saldo, transações, posições, alocações, ligações,
  imports nem snapshots.
- **Filtros e ordenação** no Dashboard: pesquisa, tipo, moeda, só sincronizadas,
  esconder vazias. Ordena pelo **valor convertido**, não pelo número em bruto.

## Buckets (dinheiro com objetivo)

Dinheiro real posto de lado dentro de uma conta. Faz parte do património.

- Objetivo em valor, com indicador quando é atingido.
- **Plano por percentagem**: dizes 25% para X, 30% para Y, e a app mostra o
  desvio e tem um botão para aplicar.
- Ajuda a manter a soma nos 100% — quando mexes numa percentagem, sugere ajustar
  as outras em vez de te deixar criar um plano impossível.
- Aviso de sobre-alocação quando prometes mais do que a conta tem.

## Orçamentos (limites de gasto)

Limite mensal por categoria de despesa. **Não é a mesma coisa que um bucket** e
a app insiste nisso: um bucket é dinheiro que existe, um orçamento é uma
intenção. Um orçamento não move nem guarda nada, e passar do limite não te custa
nada além de saberes que passaste.

- Uma linha por categoria por mês, para que editar dezembro não reescreva aquilo
  contra o qual novembro foi julgado.
- Barra de progresso com **marca vertical a mostrar onde vai o mês** — 80% gasto
  no dia 10 é um problema, no dia 28 é normal.
- Aviso de "à frente do ritmo", calado no início e no fim do mês, onde não
  serve de nada.
- Separa gastos **sem categoria** de gastos **em categorias sem limite**. São
  problemas diferentes e pedem ações diferentes.
- Copiar limites do mês anterior, sem sobrepor o que já lá está.

## Subscrições

O que sai todos os meses aconteça o que acontecer.

- Cadências semanal, mensal, trimestral e anual, normalizadas para custo mensal
  e anual. Semanal conta 52 pagamentos, não 48.
- Ordenadas por **custo anual**, não pelo valor da cobrança: 25 €/mês custa mais
  que 99 €/ano, mas ordenar pelo valor cru põe os 99 € à frente.
- Próxima cobrança rola sozinha para a frente; o dia 31 encolhe para o último
  dia dos meses curtos, como fazem os emissores dos cartões.
- Cancelar **não apaga** — fica o registo do que deixaste de pagar, e a app
  lembra-te de confirmar no extrato daí a um mês.
- Nada disto entra em nenhum total. Uma subscrição é uma *previsão*; a cobrança
  real chega como transação normal e é contada aí.
- **Cobranças para confirmar** (17/09/2026): no dia de cada cobrança, a app
  propõe a despesa no dashboard e em Subscriptions — registar, dizer que já está
  registada (mostra a despesa parecida) ou saltar. Nunca cria nada sozinha, e cada
  cobrança só pode ser respondida uma vez (`subscription_charges`, par único).

## Cash Flow

Receitas, despesas e transferências entre contas próprias.

- Categorias e subcategorias, criadas e geridas por ti.
- Transferência é um par ligado de transações, não uma despesa mais uma receita
  soltas.
- Tags por transação.
- Edição e remoção com confirmação.

## Importar extratos

Cada banco escreve um ficheiro diferente. O Money OS aceita extratos e mantém
as ligações diretas desligadas. A [análise F38](docs/OPEN_BANKING.md) distingue
o piloto pessoal da oferta de informação sobre contas a terceiros.

A solução: a app fixa **um** formato e dá-te uma instrução que converte
qualquer coisa nesse formato.

- Instrução gerada com **as tuas categorias e a tua moeda** já lá dentro.
- Proíbe explicitamente as três coisas que estragam um import em silêncio:
  separador de milhares, cercas de markdown à volta da resposta, e valores sem
  sinal. E proíbe inventar, juntar ou "corrigir" linhas.
- Deteta a cerca ``` esquecida no ficheiro e diz-te exatamente isso.
- **Um ficheiro nunca cria uma categoria nova.** Se o AI escrever "Groceries"
  onde tens "Food", fica em branco. Já foi preciso limpar 48 categorias
  duplicadas neste projeto uma vez.
- Uma categoria só é aplicada se pertencer ao lado certo do registo: "Salário"
  numa despesa é ignorado.
- Pré-visualização de todas as linhas antes de escrever fosse o que fosse, com
  duplicados e ilegíveis marcados.
- **Undo por ficheiro** — remove todas as transações que vieram daquele import.
- Também aceita o CSV do próprio banco com mapeamento manual de colunas, e
  suporta colunas débito/crédito separadas ou uma coluna assinada.
- O parser de valores aguenta `1.234,56`, `1,234.56`, menos à direita,
  parênteses e símbolos de moeda. As datas são dia-primeiro (europeu) e rejeitam
  31 de fevereiro.

## OKX, e a terceira credencial

O sétimo connector. Lê a conta de negociação e usa o `eqUsd` que a própria OKX
publica por moeda — em vez de ir buscar preços, o que é uma chamada a menos e
garante que a app e o ecrã da OKX não podem discordar sobre quanto vale uma
posição.

**Trouxe uma mudança de esquema.** A OKX e a KuCoin emitem *três* coisas: chave,
segredo e uma passphrase escolhida ao criar a chave, exigida em cada pedido
assinado. A app só guardava duas. Há agora uma coluna `encrypted_passphrase`,
encriptada como o segredo, em coluna própria e não empacotada dentro dele — um
blob com estrutura escondida lá dentro é uma coisa que ninguém consegue
consultar e toda a gente se esquece de desembrulhar.

**A armadilha desta API:** o `code` é uma *string* e o sucesso é `"0"` — que em
JavaScript é *truthy*. `if (!code)` é falso no sucesso e falso na falha;
`if (code)` é verdadeiro nos dois. Só uma comparação explícita acerta, e a
resposta errada aqui é uma conta que parece não ter nada. Confirmado contra a API
real: um pedido bom responde `code: "0"`, um mau responde `code: "51000"`.

Lê a conta de negociação. A Funding é uma conta separada na OKX com endpoint
próprio, e o ecrã de ligação diz isso.

## Corretoras por extrato

Para **corretoras**, ao contrário das exchanges, quase nenhuma dá API de leitura
a pessoas singulares: eram a IBKR e a Trading 212, e ambas já estão ligadas. A
Degiro não tem API pública, e os clientes que existem são engenharia inversa
sobre o login — mesma objeção da Trade Republic. A cobertura de contas de
pagamento pela PSD2 não garante acesso à carteira de títulos da mesma entidade.

O caminho que funciona é o extrato, e o importador aprendeu três coisas:

**Os nomes das colunas noutras línguas.** Uma corretora exporta na língua da
conta: a Degiro escreve "Data" e "Quantidade" a um português e "Datum" e
"Aantal" a um holandês. As palavras de *tipo* já estavam traduzidas em seis
línguas há muito; os *títulos das colunas* não estavam, portanto um ficheiro cujo
conteúdo a app sabia ler era recusado pelos cabeçalhos.

**Palavras de tipo na ordem em que a corretora as escreve.** A Revolut escreve
"BUY - MARKET", que depois de tirar a pontuação fica BUYMARKET — e a tabela só
tinha MARKETBUY. A mesma palavra na outra ordem é a mesma palavra.

**Ficheiros sem coluna de tipo nenhuma.** O extrato de transações da Degiro não
tem: uma compra é quantidade positiva e uma venda é negativa, e não há mais nada
na linha que diga qual. Agora o sinal é lido — mas só em último recurso, só se o
ficheiro tiver coluna de ISIN (que é o que o marca como negociação e não como
despesa), e o ecrã diz quantas linhas vão ser tipadas assim **antes** de
importares. Uma linha sem quantidade — um depósito, uma taxa, um dividendo — não
é adivinhada: é reportada como ilegível.

> **Aviso honesto:** estes formatos foram escritos a partir da forma documentada
> de cada extrato, não de ficheiros reais passados pela app. Provam que o
> importador aguenta a *forma*; um ficheiro a sério continua a ser o que
> encontra o detalhe em que ninguém pensou.

## Investimentos

Módulo separado da contabilidade, de propósito.

- Posições com símbolo, quantidade, preço de entrada, P&L calculado.
- **Long e short.**
- **Reforçar** (preço médio recalculado) e **vender parcialmente** (P&L
  realizado guardado à parte do não realizado — uma estimativa nunca é misturada
  com dinheiro que saiu mesmo da mesa).
- **Tags de alocação** em quatro eixos: risco, retorno esperado, horizonte
  temporal, liquidez.
- **Tipos de ativo**: cash parado, stablecoin, staking, cripto, ações, ETF,
  obrigações, imobiliário, outro. APR só aparece nos tipos que rendem.
- Ligação a uma conta existente — a conta é uma *etiqueta de localização*, o
  saldo dela é cash parado e as posições são contadas por cima, sem sobreposição.
- **Playlists**: grupos de posições que tens. A página mostra os totais de cada uma
  e, por baixo, as posições que a compõem (valor, P&L não realizado e peso). Uma
  posição, uma trade ou um instrumento da watchlist pode estar em **várias
  playlists** e conta o valor inteiro em cada uma — por isso as playlists podem
  somar mais do que a carteira, que conta cada posição uma vez.
- **Nomes dos tickers** (Definições → Ticker names): um nome teu por ticker
  ("Ouro físico" em vez de `IGLAl_EQ`), mostrado em todo o lado com o ticker
  pequeno ao lado — tabelas, análise, relatórios, widget e exportações.
- **Watchlist**: coisas que não tens, com preço-alvo e notas.

## O que deves (passivos)

O maior erro conceptual que a app teve, e não foi um teste que o apanhou — foi
ler uma lista do que uma app de finanças deve fazer.

Durante meses a app somou **ativos** e chamou ao resultado património. Isso está
certo para quem não tem hipoteca, crédito automóvel nem saldo de cartão, e
errado para quase toda a gente — e o erro corria na direção lisonjeira.

O `computeNetWorth` reporta agora `assets`, `liabilities` e um `total` que é a
diferença. Dever mais do que se tem aparece como negativo, não é limado a zero.

Duas decisões dentro disso:

- **A dívida sai do número de topo e de mais nada.** O `cash`, a carteira e o
  `guaranteed` continuam a descrever só os ativos — uma hipoteca não torna o
  dinheiro na conta menos gastável.
- **As fatias de propósito somam aos ativos, não ao património.** Uma hipoteca
  não é um quinto propósito que o dinheiro serve; é dinheiro que não se tem.
  Subtraí-la lá encolheria o "livre para gastar" pelo empréstimo inteiro — o
  conselho errado no dia em que há prestação para pagar.

**A armadilha que isto podia ter criado:** as contas podem ficar negativas, por
decisão, porque cartões e descobertos ficam mesmo. Esse saldo já reduziu o
património uma vez. Por isso cada dívida declara se já é um saldo negativo numa
conta — mesma regra do `balanceMeaning`, aplicada ao outro lado do balanço.

A página diz o que um saldo não diz: quanto custa dever por mês, e quando a
dívida acaba. O `payoffMonths` devolve **"nunca"** em vez de um número enorme
quando o pagamento só cobre os juros — a armadilha do pagamento mínimo é
*nunca*, e "417 anos" faria isso parecer muito tempo.

## Retorno a sério: TWR e TIR

Lucro sobre o custo deixa de ser um retorno assim que entra ou sai dinheiro:
depositar 500 € torna a carteira maior sem nada ter desempenhado. Duas medidas
agora, lado a lado, e nenhuma é chamada *o* retorno — respondem a perguntas
diferentes e discordarem é o caso normal.

- **TWR** (time-weighted) retira depósitos e levantamentos. Responde a *"as
  minhas escolhas foram boas?"*.
- **TIR** (money-weighted, o XIRR de uma folha de cálculo) mantém-nos. Responde
  a *"como é que o meu dinheiro se portou?"*.

**Ambas se recusam a responder nesta conta, e esse é o resultado que interessa.**

A primeira execução deu um TWR de **+8091% em 18 dias**. A matemática estava
certa: a série de valor começa a 7 de agosto porque foi quando as contas foram
ligadas, e a app a ser preenchida leu-se como uma carteira a multiplicar. E a
TIR nem se resolvia — contribuições líquidas de **−46 €** contra uma carteira de
**730 €**, aritmeticamente impossível, porque os depósitos de três plataformas
não estão registados em lado nenhum.

Dois guardas, cada um testado:

- `historyLooksLikePerformance` rejeita uma série que começa abaixo de um quinto
  do próprio pico. Nada nos dados distingue uma carteira a crescer de uma app a
  ser preenchida — ambas são "o valor subiu" — por isso a regra é a forma.
- `contributionsExplainValue` rejeita a TIR quando o que entrou não explica o que
  se tem. Um registo incompleto de contribuições não é uma imprecisão pequena
  nesta métrica; é outra pergunta a ser respondida.

Onde falta número, a página escreve **"Not measurable yet"** com a razão, nunca
um traço — um traço lê-se como zero, e zero é uma medição.

**O que os faz aparecer**, sem mais trabalho: o TWR assim que houver um período
de histórico que comece com a carteira já completa; a TIR quando os depósitos
das outras plataformas estiverem registados.

## Contra o mercado

O TWR ao lado do que o índice fez **na mesma janela**, com a diferença em pontos
percentuais e as duas linhas sobrepostas, ambas a começar em 100.

Três decisões que decidem se isto é honesto:

**Compara-se o TWR, nunca o património.** O património sobe quando pões dinheiro
lá dentro e um índice não tem acontecimento equivalente — sobrepor os dois faria
um depósito parecer um dia em que bateste o mercado. A linha da carteira é a do
retorno com depósitos e levantamentos removidos, que é a mesma coisa que o nível
de um índice é.

**A janela é a que o teu retorno cobre, não a do índice.** Se a série do índice
não chega ao início do teu histórico, a app recusa em vez de comparar onze meses
de mercado contra dois da carteira e apresentar a diferença como desempenho.

**O proxy é um ETF de acumulação, e isso é a parte que carrega o peso.** Não há
série gratuita do "S&P 500 com dividendos", mas há do ETF que o segue — e a
classe de ações importa mais do que o índice. Um fundo de acumulação reinveste
os dividendos por dentro, portanto o preço dele *é* uma série de retorno total.
Um de distribuição perde o dividendo no preço a cada pagamento, o que subavaliaria
o índice em cerca do rendimento dele todos os anos: uns dois pontos num tracker
mundial, pequeno o suficiente para parecer certo e grande o suficiente para
inverter o veredicto. A app mostra o símbolo que cotou, para poderes conferir.

S&P 500 via SXR8.DE e MSCI World via EUNL.DE, ambos em euros na Xetra — o que
evita precisar de uma série histórica de câmbios que a app não guarda. A série
fica guardada na base de dados; um refresh falhado deixa o gráfico de ontem de
pé em vez de o esvaziar.

## Alertas

A app sempre soube que um orçamento estourou, que uma subscrição cobra amanhã,
que um saldo não é confirmado há dois meses, que uma sincronização está a
falhar. Nunca dizia nada.

O motor decide; o canal por onde te chega é outra pergunta. No site é um sino na
barra de topo, que **só existe quando há algo a dizer** — um ícone sempre presente e
quase sempre vazio ensina-te a ignorá-lo.

**Fora da app** (17 de setembro, app 0.7.0): notificações no telemóvel, ligadas em
Settings dentro da app. A app pede `GET /api/alerts` de ~30 em 30 minutos com a sessão
da WebView e notifica cada alerta **uma vez**; um que desaparece é retirado e, se
voltar, é notícia outra vez. O site decide o que merece interromper (`shouldNotify`:
crítico e aviso, mais subscrições e watchlist; "valor sem tipo de ativo" fica só no
sino, porque é verdade todos os dias). Sem serviço de push nem conta de email: nada sai
do PC e do telemóvel, e o preço é só ouvir enquanto o telemóvel chega ao PC. No ecrã
bloqueado aparece só "Something needs your attention". Uma cobrança de subscrição por
confirmar é também um alerta, um por cobrança.

Três regras moldaram os limiares:

- **Um alerta tem de ser acionável.** "A carteira mexeu 3%" é um facto, não um
  alerta.
- **O silêncio é o estado normal.** O contador conta só crítico e aviso; uma
  subscrição a cobrar sexta pertence à lista, não a um número que significa
  "algo está mal".
- **Um alerta não pode ser uma segunda opinião.** Lê pelas mesmas funções que as
  páginas, nunca com consultas próprias.

E os limiares, que são juízos: o ritmo do orçamento só dispara depois de 1/5 do
período; as subscrições avisam a 3 dias e não a 1, para dar margem de cancelar;
um saldo manual fica velho aos 60 dias e não aos 30; uma ligação que **nunca**
sincronizou não diz nada, porque acabaste de a criar.

## Telemóvel: instalável

O esqueleto era `w-56 shrink-0` a qualquer largura, o que num ecrã de 375px
deixava **87px** para o conteúdo. Agora é uma barra fixa acima dos 768px e uma
gaveta abaixo, com fundo escurecido, fecho por Escape, por toque fora, por botão
e ao navegar.

Com `manifest.webmanifest`, ícones desenhados a partir da marca, `apple-touch-
icon` e área segura para o entalhe, a app **instala-se no ecrã principal**.

O service worker **não guarda nada em cache** — nem uma página, nem uma resposta
da API. Cada ecrã é um número lido ao vivo, e um património servido de cache é
indistinguível de um atual. Existe só para que tocar no ícone sem ligação abra
uma página que explica, em vez do erro do browser.

**Dois obstáculos que ninguém adivinharia**, ambos resolvidos e ambos registados
porque voltarão a morder: o manifest, o service worker, a página offline e os
ícones estavam atrás do redirecionamento de login e devolviam 307, o que impedia
a instalação por completo; e `md:hidden` **não funciona** num `.icon-btn`, porque
o `globals.css` define `display` depois do import do Tailwind e ganha por ser
mais tardio.

## Telemóvel: a app Android

Decidido a 13 de setembro: a app do telemóvel é **o próprio site**, com tudo o que
tem, aberto a partir do PC. `android-shell/` é uma app Android mínima — um ecrã, em
Java, sem bibliotecas — que abre o site em ecrã inteiro e acrescenta o que um browser
daria: escolher ficheiros para importar, guardar exportações em Transferências, o gesto
de voltar e as ligações para outros sites abertas no browser.
`SITE_PARA_TELEMOVEL.cmd` prepara o site, põe-no na rede de casa e mostra o endereço a
escrever na app. Como instalar, usar e compilar: `docs/APP_ANDROID.md`.

**No telemóvel cada página abre só com o essencial.** Abaixo dos 768px só abrem os
painéis que a página marca como essenciais; os outros ficam fechados, a um toque, e
uma escolha já feita no aparelho é respeitada. O gráfico, a auditoria e as ferramentas
de preços em Investments, e os formulários do Cash Flow, dobram-se da mesma maneira.
No PC nada muda.

**Quatro coisas falhavam só no telemóvel.** Pelo endereço Wi-Fi (`http://192.168.…`)
o browser não considera a ligação segura e retira três funções inteiras: gerar
identificadores, calcular a impressão digital de um ficheiro e copiar para a área de
transferência. O botão +, os formulários de cashback, os botões de copiar e as duas
importações rebentavam — e no PC, onde se testa, tudo funcionava. Agora usam
alternativas que funcionam nos dois.

**Simple e Complex.** No telemóvel escolhes entre **Simple** (o essencial) e
**Complex** (todas as opções); a escolha fica no aparelho e no PC aparece sempre a
interface completa. Barra de navegação em baixo, pesquisa de páginas, tabelas largas
mostradas como cartões e textos longos recolhidos.

**Ecrãs com disposição própria no telemóvel** (17 de setembro): Trade history
(resumo, filtros, calendário diário, evolução e resultado por tipo de trade primeiro,
cartões por trade), Dividends (um cartão com o total, pagadores em cartões,
pagamentos por mês), Open positions (posições abertas primeiro, cartões; em Simple
sem tags nem preços para editar) e Connections (cartão curto com estado, valor e
Sync now; o resto, incluindo Remove, em Details). Playlists mostram as posições de
cada playlist, no PC e no telemóvel.

**Registar um gasto sem abrir a app primeiro** (app 0.2.0, 17 de setembro): widget
no ecrã principal com Despesa e Receita, os mesmos dois atalhos ao tocar sem largar
no ícone e uma notificação fixa opcional, ligada em Settings. Todos abrem a app
diretamente no registo rápido do site; nada é gravado fora desse formulário.

**Alertas como notificações** (app 0.7.0): ver a secção Alertas.

**Widgets com valores e definições rápidas** (app 0.3.0 a 0.6.0): widgets Money OS, Net
worth, Where the money is, Cash flow, Investments (todas as posições numa lista que
desliza, com P&L em € e %), Allocation, Winners & losers, Dividends e Open trades, com
imagem de exemplo na lista de widgets, lidos de `/api/widget` com a sessão da app e com os
últimos valores guardados no telemóvel para mostrar fora de casa, sempre com a hora;
botões Record expense e Net worth no painel das definições rápidas.

**Onde ficam as chaves das corretoras.** Na base de dados, cifradas; a chave que as
decifra só existe no `.env` do PC. O telemóvel não guarda chaves. Chaves só num
dispositivo existem apenas na app separada `mobile/` — é a tarefa E02.

**Limites:** só em casa, no mesmo Wi-Fi, com o PC ligado; o tráfego na rede local não
é cifrado; não há modo offline.

## Preços automáticos

Construído depois da primeira versão deste documento, que o listava como falta.

Posições em ações e ETFs são avaliadas a partir do **ISIN**, sem teres de
escrever preços à mão. A cadeia é ISIN → símbolo → cotação, e tem três
verificações, cada uma existente porque faltou uma vez:

1. **A moeda tem de vir declarada e bater certo.** A primeira versão deixava
   passar qualquer resposta que omitisse o campo. Um número sem etiqueta é o
   único caso em que estar errado é indetetável. Recusa, nunca converte.
2. **O preço tem de ser recente.** Uma praça que deixou de negociar há anos
   continua a responder, com o instrumento certo e a última cotação que teve.
   O SXR8 andava nos 425 € em 2021 e nos 714 € em 2026, e a app mostrava 425.
3. **O conjunto tem de concordar com a corretora.** Os preços são todos
   recolhidos, a soma é comparada com o que a conta declara, e só então
   gravados. Gravar cada preço à medida que chega foi o que deixou onze preços
   individualmente plausíveis produzirem uma carteira a perder quando estava a
   ganhar.

## Câmbio histórico

Também listado como falta na primeira versão, e também já feito.

Cada snapshot guarda **a taxa do dia**, por isso o gráfico do património deixa
de reescrever o passado à taxa de hoje. Com um pormenor honesto: está resolvido
**para a frente**. Os snapshots antigos não têm taxa guardada e continuam a usar
a de hoje — mas o gráfico **diz que esse troço é aproximado**, em vez de o
apresentar como exato. O erro não desapareceu do passado; deixou de ser
invisível.

## Histórico de trades

O que *fizeste*, por oposição ao que tens. As outras tabelas descrevem o
presente e são substituídas a cada sincronização — uma posição que fechaste
simplesmente deixa de ser devolvida, e era por isso que não deixava rasto
nenhum.

- Duas fontes: os fills que as plataformas reportam (a Hyperliquid dá-os todos)
  e a importação de extrato para as que não reportam.
- Re-sincronizar é gratuito: a deduplicação usa o id de trade da própria
  plataforma.
- **Comissões ficam ao lado do valor, nunca dentro dele.** Somá-las ao montante
  faria o livro subtraí-las duas vezes.
- **P&L realizado fica nulo quando o fill abriu posição** em vez de fechar. A
  Hyperliquid escreve "0.0" nesses casos e guardá-lo poria no histórico trades
  empatadas que nunca existiram.

Quatro painéis por cima: resultado ao longo do tempo, resultado por
instrumento, com que frequência negoceias, e quanto tempo aguentas uma posição.
As comissões são sempre uma linha própria — numa conta pequena costumam ser
maiores do que o resultado, e só a linha líquida diz isso.

Horas em **UTC**, e a página di-lo. A app não sabe onde estavas quando
colocaste cada ordem, e um gráfico com horas erradas seria lido como facto.

## Abrir um grupo na análise de performance

Clicar num grupo — "Long term", "Unset", o que for — abre-o e mostra as posições
que o compõem, com **quanto cada uma pesa dentro do grupo** (não na carteira: a
percentagem da carteira já está na linha de cima, e repeti-la responderia a uma
pergunta que ninguém fez).

Os membros vêm agarrados ao grupo, não são procurados outra vez ao abrir. São as
mesmas linhas de que os totais foram somados, portanto o detalhe **não pode**
discordar da linha em que está pousado.

Está no URL (`?open=...`) e não em estado de componente: a página é de servidor,
já constrói query strings para agrupar e ordenar, e assim a vista aberta é um
link a que se volta.

**Grupos dentro de grupos.** "Then by" divide cada grupo outra vez — cada playlist
por risco, cada conta por tipo de ativo. Abrir um grupo mostra os seus subgrupos
(com a percentagem **do grupo**, não da carteira) e abrir um subgrupo mostra as
posições. Por cima, **filtros** em qualquer dimensão pela qual se agrupa, vários
valores em cada. Tudo fica no URL (`then`, `sub`, `f_<dimensão>`) e nas vistas
guardadas; as vistas antigas continuam a abrir.

### A coluna "Realized" só conseguia mostrar zero

Descoberto ao construir isto. O `realizedPnl` de uma posição só é escrito por uma
venda feita **à mão dentro da app** — para quem tem tudo por connector ou por
importação é zero em todas as posições. A tabela de performance lia só isso,
portanto a coluna era estruturalmente incapaz de mostrar outra coisa.

O realizado a sério está no histórico. Agora é ligado por instrumento, com a
mesma normalização do emparelhamento (`IGLAl_EQ` ↔ `IGLA`), e nos teus dados os
grupos passaram a mostrar **−16,51 €** em *short* e **−5,41 €** em *Unset* em vez
de zeros.

### O que continua sem poder ser mostrado

Um instrumento vendido por completo não guarda etiqueta de risco nem de
horizonte — a posição deixou de existir — portanto **não pode ser colocado em
grupo nenhum**. As suas trades fechadas estão no histórico, e o painel diz isso
em vez de deixar uma ausência que se lê como "nunca negociaste nada disso".

## O que ainda não foi classificado

Painel novo na Análise da carteira, e apareceu por causa de uma medição: **das
tuas 26 posições, nenhuma tinha as quatro etiquetas**, e 780 € dos 850 estavam
em posições incompletas.

Isso importa porque as repartições por risco, retorno esperado, horizonte e
liquidez metem tudo o que está por responder num grupo chamado *unset* — que se
lê como uma categoria e não como uma confissão. Os gráficos estavam
maioritariamente a desenhar a ausência de resposta, e a página não o dizia.

O painel diz, por eixo, **que percentagem do valor da carteira aquele gráfico
descreve**, e lista as posições a preencher **por ordem de dinheiro**, não por
quantas etiquetas faltam: classificar a posição de 105 € muda todos os gráficos
da página, classificar a de 0,13 € não muda nada, e uma lista ordenada por
incompletude poria as duas ao contrário.

Uma cobertura de zero por cento aparece a vermelho. Uma carteira sem valor
nenhum aparece a traço, não a 0% — uma percentagem de zero é uma pergunta sem
resposta.

## Etiquetar uma posição já fechada

Uma posição que vendeste não existe em ecrã de carteira nenhum, e *"aquela foi
um erro"* é sobretudo uma coisa que se quer dizer **depois** de fechar.

A tabela "Result by instrument" no histórico já lista as fechadas, e tem agora
uma coluna de tags. Editar ali escreve o conjunto em **todos** os eventos
daquele instrumento — o que também normaliza um conjunto que tivesse divergido
entre linhas.

Não há uma segunda tabela de etiquetas por símbolo. É o mesmo armazenamento por
evento, portanto o filtro de tags, as contagens e o vocabulário continuam a
funcionar sem saber que isto existe — e um símbolo com posição e um sem posição
etiquetam-se da mesma maneira.

As etiquetas mostradas por instrumento são a **união** das dos seus eventos, e
lidas da lista não filtrada: filtrar por "mistake" não pode fazer parecer que as
outras etiquetas foram removidas.

## Tags nas trades, e realizado ao lado de não realizado

**Podes etiquetar qualquer evento do histórico**, incluindo os antigos. Escreves
na célula Tags, Enter, e fica gravado. Clicar numa tag filtra por ela, e há um
filtro de tags ao lado dos outros.

Usa o mesmo vocabulário (`tags`) das transações em vez de criar um segundo — uma
tag posta numa transação e outra posta num trade têm de ser a mesma tag, senão
"erro" fica arquivado duas vezes em duas grafias e nenhuma se encontra pela
outra. A comparação é sem distinção de maiúsculas, pelo mesmo motivo.

Uma linha sem etiqueta **não** é uma linha etiquetada "nenhuma": não há valor de
filtro que a selecione, porque escolher a ausência de etiqueta é outra
funcionalidade e fingir que uma tag a faz seria pior do que não a oferecer.

### Resultado por instrumento

Tabela nova com o **realizado** (o que fechar produziu) ao lado do **não
realizado** (o que ainda está em cima do que tens). Só o primeiro é dinheiro que
tens.

O difícil não foi mostrar, foi juntar: **de 30 símbolos negociados, só 5
coincidiam** com a carteira. As falhas eram duas famílias e um não-problema:

- **Trading 212** guarda a grafia da API contra a do extrato: `IGLAl_EQ` contra
  `IGLA`, `EUN3d_EQ` contra `EUN3` — uma letra minúscula de praça e `_EQ`.
- **A Trade Republic dá o nome** onde o extrato dá o ticker: `Bitcoin` contra
  `BTC`. Não há regra que transforme um no outro, só uma tabela de nomes, e esta
  app não adivinha nomes.
- **Posições fechadas**, que são a maioria. Não terem não realizado é a resposta
  certa, não uma falha.

Essa última distinção é o que torna o ecrã honesto: o `holdingMatch.ts` reporta
"fechada" e "sem par" como coisas diferentes, e a página **nomeia** os
instrumentos que as negociações dizem estar abertos e que não conseguiu ligar a
uma posição. Em falta, não zero.

A normalização é de propósito estreita — só uma letra minúscula antes de `_EQ`.
Uma regra que tirasse qualquer letra final estragaria todos os tickers que
acabam numa, que são quase todos.

Nos teus dados passou de 5 pares exatos para **10**, com 9 corretamente
fechadas e 10 nomeadas como sem par.

## Filtrar o histórico de trades

Instrumento, tipo, conta, playlist, tipo de ativo, tag, direção e intervalo de
datas, na página do histórico. **Cada filtro aceita vários valores** — Crypto *ou*
ETF — e os campos juntam-se (Crypto ou ETF, *e* na conta X). "Nenhum" também é uma
escolha (sem playlist, sem tag, sem classificação). Uma combinação pode ser
**guardada com um nome** e reaberta com um toque. A mesma regra vale nos
Movimentos (conta, categoria, tipo e um intervalo de valores) e está num só sítio,
`lib/filters/multi.ts`.

**O ponto não é esconder linhas da tabela — é que todas as figuras se
recalculam sobre o que resta.** Filtras para BTC e a curva de P&L, a taxa de
acerto, o tempo médio de posição e o tamanho médio passam todos a ser sobre o
BTC. Mostrar a taxa de acerto da conta inteira ao lado de linhas de um
instrumento seriam duas respostas para a mesma pergunta, e nada no ecrã diria
qual era qual.

Sai de graça do desenho: o `lib/trading/stats.ts` são funções puras sobre um
array, portanto filtrar é chamá-las outra vez com menos linhas. Não há uma
segunda implementação de "taxa de acerto", e não pode haver.

As opções vêm dos dados, não de uma lista fixa — cada uma tem pelo menos uma
linha, portanto nenhuma escolha isolada deixa o ecrã vazio. Duas escolhas
combinadas já podem, e aí o ecrã diz que cada filtro tem eventos mas não têm
nenhum em comum.

**Três vazios diferentes, e o ecrã distingue-os.** Nada corresponde; há eventos
mas nenhum é compra ou venda (dividendos e transferências não têm resultado de
negociação); ou há trades mas nenhum fechou posição ainda. Os três desenham
gráficos vazios e querem dizer coisas diferentes.

## Duas coisas que o histórico contava mal na IBKR

Reportado do ecrã, com dados reais, e eram dois erros distintos.

**Uma conversão cambial não é um trade.** A IBKR regista uma conversão como
compra ou venda de `EUR.USD`, portanto ter uma ação em dólares numa conta em
euros produz um rio delas. Na tua conta o `EUR.USD` era **o instrumento mais
"negociado" da app** — 17 linhas, mais do que qualquer posição a sério — e
contava para tudo: número de trades, taxa de acerto, tamanho médio, repartição
por instrumento. **22 trades passaram a 5.**

A regra exige que **as duas metades sejam moedas**, e é isso que a torna segura:
o `BRK.B` parte-se em `BRK` e `B`, nenhum é moeda, e um ticker verdadeiro com
ponto fica intacto. Testar só pelo ponto tê-lo-ia engolido.

**Uma corretora que não reporta resultados não é uma corretora sem resultados.**
Só a Hyperliquid publica P&L realizado por execução — 46 linhas em 96. A IBKR
não publica em nenhuma das 22, e a Trading 212 em nenhuma das 30. Por isso o
ecrã dizia *"none of which has closed a position yet"* sobre uma conta que
comprou 3,465 FEMY e vendeu os 3,465 duas semanas depois.

A app já sabia responder: o `reconstruct.ts` emparelha compras com vendas por
custo médio. O histórico passou a fazer o mesmo — **o FEMY aparece agora com
0,77 € realizados** — e mantém os dois tipos de número **separados**. A figura da
corretora ganha sempre onde existe; onde não existe, o ecrã diz que aquele
número foi calculado pela app sob custo médio e que os dois não vão bater
exactamente.

Uma venda sem nada comprado antes fica de fora, em vez de ser avaliada contra
custo zero — isso reportaria a receita inteira como lucro, que é a mentira mais
lisonjeira possível.

## Escrever ou colar no histórico

O importador do histórico só aceitava **ficheiro**. Agora tem dois botões:
*Upload a file* e *Paste or type*.

A caixa de texto serve os dois casos que o ficheiro não servia: um trade que te
lembras e queres registar, e uma tabela copiada da página da corretora. Antes
tinhas de gravar isso num ficheiro sem razão nenhuma.

**É o mesmo leitor.** Extraí a análise do `handleFile` para uma função só, que
os dois caminhos chamam — dar a cada um o seu parser é como os dois começam a
discordar sobre que colunas são obrigatórias. Uma linha que seria recusada num
ficheiro é recusada aqui, com a mesma razão.

O botão **"Start from an example"** preenche a caixa com o cabeçalho e três
linhas de exemplo, porque a primeira linha tem de ser o cabeçalho e escrever
isso de memória não é razoável.

O texto colado é resumido em SHA-256 como um ficheiro, portanto colar as mesmas
linhas duas vezes é reconhecido como o mesmo lote. E fica no histórico de
imports com a data — o **Undo** funciona igual para o que escreveste à mão.

## P&L realizado, como as plataformas o reportam

O que cada plataforma diz que as trades fechadas renderam, **lido e nunca
reconstruído**. Um número calculado aqui com o nosso próprio método de custo
discordaria em silêncio do que a corretora te mostra, e não haveria forma de
saber qual estava certo.

Quando uma plataforma não diz, fica **desconhecido** — não zero. "Não realizaste
nada" e "ninguém nos disse" não podem aparecer iguais.

## Manual

Em `/manual`, dentro da app. Usa as mesmas palavras dos ecrãs, de propósito: se
um rótulo mudar e o manual continuar com o antigo, a diferença fica visível a
quem estiver a ler ao lado do ecrã.

## Análise da carteira

- Agrupável por nove eixos: playlist, conta, tipo de ativo, risco, retorno,
  horizonte, liquidez, long/short, posição.
- Ordenável por sete colunas em ambas as direções.
- **Vistas guardadas**: nomeias uma combinação e voltas lá num clique. Como o
  estado vive no URL, a vista é marcável nos favoritos. O que está guardado é
  validado ao ser lido — uma vista gravada antes de uma opção mudar de nome
  degrada em vez de abrir um ecrã vazio.
- Estável vs flutuante, resumo de staking, maiores movimentos.
- **Avisos de concentração** (HHI e número efetivo de posições).
- **Avisos de desencontro horizonte/risco**: dinheiro de curto prazo numa
  posição volátil.
- Botão para incluir ou excluir spot e stablecoins da análise.
- **Setores, países e regiões** (18 de setembro): as ações e ETFs detidos por setor,
  país e região, com dados do Yahoo Finance (`quoteSummary`, lido com cookie e
  "crumb"; só os símbolos saem do PC). Uma ação conta pelo seu setor e sede; um ETF
  é repartido pelos pesos por setor que o fornecedor publica (sobre a parte em ações;
  dinheiro e obrigações do fundo ficam "Unclassified"). O Yahoo não dá os países das
  empresas de um fundo, por isso um ETF fica "Unclassified" em país e região em vez
  de ser adivinhado. Cripto, dinheiro e outros ficam de fora e a página diz quanto.
  Os perfis ficam na tabela `asset_profiles` (relidos ao fim de 30 dias; "não
  encontrado" repetido ao fim de 7), pedidos num botão, 25 de cada vez. Lista de
  correspondências para verificar e esquecer uma errada. Lógica em
  `src/lib/portfolio/exposure.ts` (testada).
- **Dentro dos ETFs** (18 de setembro): tabela das empresas que tens, somando às
  ações diretas o que os teus ETFs têm delas (valor do ETF × peso). A mesma empresa
  em listagens diferentes ("AAPL" no fundo, "APC.DE" em Frankfurt) junta-se pelo nome
  sem forma jurídica (`companyKey`). O Yahoo só dá as ~10 maiores posições de cada
  fundo: a página diz quanto dos fundos isso cobre e o resto não é repartido por
  palpite. Guardado em `asset_profiles.top_holdings` (migration 0046). Lógica em
  `src/lib/portfolio/lookThrough.ts` (testada).
- **Calendário de dividendos** (18 de setembro): na página Dividends, "Expected next"
  mostra por instrumento a data **anunciada** pela empresa (dia de pagamento, ou o
  ex-dividendo enquanto o pagamento não sai; Yahoo `calendarEvents`) ou, sem ela, a
  **estimada** pelo ritmo dos teus pagamentos, sempre a dizer qual é. Uma data
  anunciada que já passou não conta; relê-se ao fim de uma semana. "The next twelve
  months": o que as posições ainda detidas pagaram nos últimos 12 meses, na moeda
  base, com as vendidas deixadas de fora e o valor dito. O widget Dividends usa a
  mesma lista. Datas em `asset_profiles` (migration 0048). Lógica em
  `src/lib/portfolio/dividendCalendar.ts` (testada).
- **O que custa investir** (18 de setembro): quanto os fundos levam por ano (valor ×
  TER publicado pelo fornecedor, lido do Yahoo `fundProfile`) com o TER médio
  ponderado, e as comissões pagas por ano e por conta — as de cada compra/venda
  (somadas como no gráfico do Trade history, com teste que o garante) e os movimentos
  FEE (custódia, etc.). Fundo sem TER publicado aparece como "TER unknown", nunca
  como grátis. TER em `asset_profiles.expense_ratio`; `version` faz reler perfis
  antigos (migration 0047). Lógica em `src/lib/portfolio/costs.ts` (testada).

## Bens avaliados à mão

(18 de setembro) Tipos de ativo novos: **Startups & private companies**, **Art**,
**Collectibles** e **Vehicles**, ao lado de Real estate. Entram como posição manual
(quantidade 1, quanto pagaste e quanto vale agora; startups por ação ao preço da
última ronda) e contam no património com a data em que o valor foi posto. Como nada os
atualiza, a app acompanha a idade da avaliação (`src/lib/portfolio/valuation.ts`,
testada): a página da posição diz "Valued … ago" e o sino — e o telemóvel, com os
alertas ligados — pede nova avaliação ao fim de 12 meses (imóveis, arte,
colecionáveis) ou 6 meses (veículos, que desvalorizam, e startups, que valem o que a
última ronda disse). Não entram em setores/países (não são ações nem ETFs).

## Kraken

O quinto connector, e o primeiro construído sem uma conta por trás. Lê saldos
(`BalanceEx`), a avaliação da conta (`TradeBalance`) e preços públicos. Nenhum
endpoint que mova seja o que for é sequer importado, e a chave que pede só
precisa da permissão *Query Funds*.

Três coisas desta API decidiram o desenho:

**Um erro chega com HTTP 200.** A Kraken responde a uma chave errada com
`{"error":["EAPI:Invalid key"],"result":{}}` e um estado 200. Quem só olha para
o estado lê uma conta vazia — uma credencial errada a aparecer como uma carteira
que desapareceu. O `krakenError` existe para isso nunca ser lido como dado.

**Os códigos de ativo não são tickers.** Bitcoin é `XXBT`, euro é `ZEUR`, e os
prefixos X e Z são um esquema antigo que a Kraken deixou de aplicar. A regra não
pode ser "tirar a primeira letra": `XTZ` é Tezos, e ficaria `TZ`. Os sufixos
também contam — `.S` é staking e `.F` é o produto de rendimento, e ambos são o
mesmo ativo noutro estado.

**O nome de um par é da corretora, não teu.** O DOGE tem código `XXDG` e negoceia
no par `XDGUSD` — e um par chamado `XXDGZUSD` **não existe**. Construir o nome a
partir dos códigos daria nada, e um preço em falta é indistinguível de um ativo
não listado, portanto a moeda ficaria sem preço para sempre sem ninguém perceber
porquê. O connector pergunta que pares existem e junta pelo identificador, que é
a mesma lição que a Hyperliquid ensinou cara.

Verificado contra a API real no que não precisa de credenciais: 1437 pares lidos,
oito preços resolvidos, e a assinatura reproduz exatamente o vetor publicado na
documentação da Kraken. **Por verificar:** os dois endpoints privados, que
precisam de uma chave.

## Binance

O sexto connector, e o segundo construído sem conta. Lê a carteira **Spot** e
avalia-a com os preços públicos. Só precisa da permissão *Enable Reading*.

**Lê a Spot e mais nada, e diz isso antes de ligares.** O dinheiro em Funding,
Simple Earn, Futuros ou produtos bloqueados vive em carteiras separadas, cada
uma com o seu endpoint e a sua resposta, e nenhuma se escreve sem uma chave real
sem adivinhar o formato. Apresentar um total parcial como se fosse inteiro é o
erro que este projeto mais vezes já removeu, portanto o limite está escrito no
ecrã de ligação em vez de escondido.

A regra dos símbolos aqui é o **inverso** da Kraken, e as duas saem do mesmo
princípio: usar a direção que a corretora define.

Verifiquei contra o `exchangeInfo` real que `symbol === baseAsset + quoteAsset`
nos **3645 símbolos**, sem uma única exceção — portanto compor `BTC` + `USDT` e
procurar o resultado é exato. Mas o sentido contrário não é: **oito símbolos
reais decompõem-se de duas maneiras** contra a própria lista de cotações da
Binance. O `BTCBUSD` é (BTC, BUSD) e também lê como (BTCB, USD). Quem partisse a
string para saber o que ela cota acertaria quase sempre e erraria em silêncio
naqueles — que é o pior resultado possível. Aqui compõe-se, nunca se decompõe.

O `exchangeInfo` são 16,65 MB e o `ticker/price` são 153 KB, o que é a razão
prática para os preços virem do segundo.

Verificado contra a API real no que não precisa de credenciais: 3080 símbolos
com preço lidos de 3688 devolvidos — e os 608 que caíram são **todos** preço
exatamente zero, pares há muito deslistados (BCC, HSR, OAX, MCO). Os preços
batem com os que a Kraken dá a 0,14%, que é a diferença normal entre duas
exchanges. A assinatura reproduz o vetor publicado pela Binance. **Por
verificar:** o `/api/v3/account`, que precisa de uma chave.

## Verificar um connector contra a tua conta

`scripts/probe-kraken.mjs`, `probe-binance.mjs` e `probe-okx.mjs`, ao lado dos
que já existiam para a Bybit, a Hyperliquid e a IBKR.

Cada um chama os endpoints a sério com as tuas chaves, e imprime a **forma** da
resposta com todos os valores substituídos por `<amount>` — dá para colar a
saída sem expor quanto tens. As credenciais assinam o pedido e nunca são
impressas.

A parte útil é a última linha de cada um: **os campos que a resposta traz e o
parser não lê.** É aí que aparece uma carteira que falta ou um estado que não
está a ser tratado, e não é coisa que um teste encontre — os testes verificam o
que já se percebeu.

Correndo-os com credenciais falsas, o caminho de erro dos três ficou verificado
contra a realidade:

| Venue | Resposta a uma chave errada |
|---|---|
| Kraken | **HTTP 200** com o erro no corpo — a armadilha contra a qual o connector foi desenhado |
| Binance | HTTP 401, `code -2015`, que significa chave *ou* IP *ou* permissão |
| OKX | HTTP 401, `code "50119"` — string, e o sucesso é `"0"` |

Falta o caminho de sucesso dos três, que precisa de chaves reais.

## Ligações a plataformas

Arquitetura: Connector → Normalizer → Base de dados → UI. Acrescentar uma
plataforma é um `case` e uma pasta.

**Só de leitura por construção.** A interface `Connector` não tem nenhum método
capaz de colocar uma ordem ou mover fundos. Não é uma promessa, é a forma do
código.

| Plataforma | Estado | Notas |
|---|---|---|
| Hyperliquid | Funciona | Endpoint público, sem credenciais. Traz também o histórico de trades |
| Trading 212 | Funciona | Chave API, gerada com as permissões de ordens desligadas |
| Bybit (global) | Funciona | Chave API + secret, IP na allowlist |
| Bybit EU | **Impossível** | Ver abaixo |
| Interactive Brokers | Funciona | Precisa do gateway local a correr num computador |
| MEXC | Funciona | Spot e futuros; chave + secret |
| Kraken | Construído, por validar | Sem conta real para testar; ver F06 |
| Binance | Construído, por validar | Só a carteira Spot; ver F06 |
| OKX | Construído, por validar | Chave + secret + passphrase; ver F06 |
| Trade Republic | Só CSV | Sem API pública, por decisão. Ver `docs/trade-republic.md` |

- Credenciais cifradas com **AES-256-GCM**, IV novo por cifragem, autenticado.
  A chave-mestra vem do ambiente e nunca entra na base de dados. Ao mostrar,
  vês os últimos 4 caracteres.
- Sincronização automática enquanto o separador está aberto, e manual a pedido.
- Indicador de frescura por ligação.
- **Hyperliquid HIP-3**: o `clearinghouseState` só devolve um mercado de cada
  vez e `ALL_DEXES` dá erro 500, por isso a app percorre os `perpDexs` um a um.
  Sem isto as posições em mercados como SILVER e GOLD não apareciam.
- Se uma ligação não der, é oferecido converter em conta manual em vez de
  ficar um erro permanente na página.
- Ao apagar uma ligação, a conta vazia que ela criou vai atrás.
- Scripts de diagnóstico: `probe-hyperliquid.mjs`, `probe-bybit.mjs`,
  `probe-ibkr.mjs`.

## Moeda e câmbio

- Moeda base configurável: EUR, USD, GBP, CHF, BRL.
- Taxas automáticas, com atualização a pedido.
- Taxas fixadas à mão são **respeitadas** e nunca sobrepostas por uma
  atualização automática.
- **Sem taxa, o valor fica de fora do total e é nomeado.** Nunca é somado a 1:1.
  Isto já causou um erro real: 100 EUR + 87,70 USD apareciam como 187,70 €.

## Onde o dinheiro é gasto

Terceiro separador do Analytics, e o par do lado dos investimentos: mesma ideia,
a outra metade da app.

**Filtros:** categoria, subcategoria, comerciante, conta, intervalo de datas, e
um interruptor entre custos comprometidos e o que escolheste gastar. Mais
atalhos para o mês passado, os últimos 3 meses, os últimos 12 e o ano corrente —
escrever duas datas para perguntar "como foi o mês passado" é atrito que faz uma
página não ser usada.

**Gráficos:** rosca por categoria, barras de entradas contra saídas mês a mês,
barras por dia da semana com o fim de semana noutra cor, e uma tabela ordenável
por gasto, quota, número de transações e maior transação. A tabela é clicável —
clicar numa linha filtra por ela.

Podes trocar o eixo entre **categoria, subcategoria, comerciante e conta** sem
perder o filtro. O comerciante costuma ser o mais acionável dos quatro.

Três decisões que decidem se os números são honestos:

**As transferências nunca contam como gasto.** Mover 500 € da conta à ordem para
a poupança não é gastar, e contá-lo fazia o mês parecer 500 € mais caro do que
foi.

**O que não tem categoria é nomeado, nunca deitado fora.** Aparece como
"Uncategorised" e o ecrã diz quanto é — é a pilha que vale a pena arrumar
primeiro, e escondê-la faria as quotas somar 100% descrevendo menos dinheiro do
que gastaste.

**Convertido antes de agrupar.** Esta é a mesma tabela de transações onde o
`actions/stats.ts` deitava fora a moeda; aqui a conversão acontece na ação e as
moedas sem taxa são deixadas de fora **e nomeadas**, nunca contadas como zero.

> **Está vazio, e vai estar até lançares transações.** Tens 0 na base de dados.
> A página funciona — verifiquei o caminho vazio contra a tua base a sério — e
> mostra uma explicação em vez de gráficos em branco. Nada aqui foi visto com
> dados reais, que é exatamente o teste que falta.

## Analytics

- Património ao longo do tempo, com **um ponto por cada medição real** e linhas
  retas entre eles. Uma curva suave desenharia valores em dias que nunca foram
  medidos.
- Dinheiro por localização e por objetivo, em donuts.
- Retornos por período, maior queda até hoje, poupança e gasto mensais,
  projeções, e quando cada objetivo chega ao fim.
- Concentração e runway.
- **Plano de independência financeira** (18/09/2026, Analytics → Future scenarios →
  "When is it enough?"): objetivo = gasto anual ÷ taxa de levantamento (3%, 3,5% ou 4%);
  tempo até lá com o património atual, a poupança média e um retorno depois da
  inflação (0/2/4/6%), mês a mês; data e idade (opcional); quanto mais cedo com mais
  100 €/mês poupados ou menos 100 €/mês gastos; gráfico contra a linha do objetivo.
  Preenchido com os teus números e todos editáveis; nada gravado. "Not within 100
  years" em vez de uma data inventada. Lógica em `src/lib/stats/independence.ts`
  (testada).
- **Relatório mensal** (17/09/2026, `/analytics/report`): um mês lido de ponta a ponta —
  receitas, despesas, saldo e taxa de poupança contra o mês anterior, categorias com
  variação, fixo e variável, orçamentos mensais, maiores despesas e património no
  início e no fim. Exporta CSV e imprime/guarda como PDF. Usa as mesmas funções de
  Where it goes; um mês sem receitas não tem taxa de poupança (não 0%).
- **Relatórios à medida** (01/10/2026, F17): semana, mês, ano ou **qualquer intervalo
  de dias** (comparado com os mesmos dias imediatamente antes), sobre o **dinheiro do
  dia a dia, os investimentos, ou ambos**. Investimentos do período: valor no início,
  no fim e ao longo do período, depósitos e levantamentos, compras e vendas, resultado
  realizado e comissões, dividendos e juros, rentabilidade ponderada no tempo e pelo
  dinheiro contra o índice escolhido, e o que se detinha no fim (hoje, com ganhos;
  num período já terminado, as posições do último dia reconstruídas dos valores
  guardados, que somam o valor da carteira nesse dia, sem ganho porque o custo de
  então não está registado — `positionsAt` em `lib/portfolio/series.ts`). No modo
  privacidade, rentabilidades e percentagens também ficam escondidas.
  **CSV** com uma secção por parte e **PDF desenhado pela própria app, com
  gráficos** (património, mês a mês, gastos por categoria, valor da carteira,
  crescimento contra o índice, composição), igual no computador e no telemóvel.
  Ecrã, CSV e PDF leem os mesmos objetos (`src/actions/reports.ts`,
  `src/lib/reports/`); os gráficos do ecrã e do PDF usam a mesma geometria
  (`charts.ts`). Uma rentabilidade sem base suficiente fica de fora com a razão, como
  na página Investments. Limite: as fontes padrão do PDF cobrem o alfabeto latino
  ocidental; um emoji num nome é omitido e outras letras aparecem como "?".

## Biblioteca

Livros e cursos, com progresso de leitura, capas e favoritos. Não toca nas
contas — está na app porque aprender sobre dinheiro e geri-lo andam juntos.

A posição editorial é **dados, não código**: o que lidera a biblioteca sai dos
campos `editorialRank`, `heroFeatured` e `specialBadge` da própria linha, nunca
de uma comparação por título. Há um teste que muda o nome do livro e verifica
que nada se mexe.

Os seeds são idempotentes por slug: voltar a correr um acrescenta o que falta e
não sobrepõe nada que tenhas editado.

## Temas

Oito temas: quatro acentos (Gold, Emerald, Indigo, Monocromático) vezes claro e
escuro. O monocromático não tem matiz nenhuma — o escuro é preto a sério, o
claro é branco a sério.

**E tem um terceiro eixo.** No monocromático podes escolher se a cor que
*significa* alguma coisa volta:

- **Nenhuma** — um ganho é mais claro, uma perda mais escura. Aguenta ser
  impresso e é legível para quem não separa vermelho de verde.
- **Verde, vermelho e ativos** — a página continua a preto e branco, e as únicas
  partes com cor passam a ser as que querem dizer alguma coisa: ganho/perda, e a
  paleta que distingue um ativo do outro nos gráficos.

Só aparece no monocromático, porque nos outros acentos os sinais já são a cores
e não haveria nada para repor.

Ao construir isto descobriu-se que o tema monocromático **não era monocromático**:
o gráfico de rosca tinha quatro cores fixas no código, portanto a partir da
quinta fatia desenhava azul, roxo e ciano numa página que tinha deitado fora
todas as matizes. As cores das fatias são tokens do tema agora.

## Auditor de invariantes

`npm run audit` — verifica contra a base de dados a sério as relações que o
próprio código promete nos seus comentários.

A razão é a que já está escrita na Parte 3: **todos os erros de números deste
projeto foram encontrados da mesma maneira** — alguém abriu um ecrã, olhou para
um número e disse *isto está mal*. Os testes estavam verdes o tempo todo. Isto é
essa inspeção, tornada repetível.

Não recalcula nada. Chama as mesmas funções que os ecrãs chamam e verifica as
relações entre elas — recalcular seria escrever uma segunda definição, que é o
erro que este ficheiro mais vezes descreve.

Verifica hoje: `cash + portfolio = assets`, `assets − liabilities = total`,
`floating + guaranteed = total`, `cost + pnl + costUnknown = floating`,
`stable + floating = held`, distribuições + juros = tudo recebido, e que cada
resultado de trade é ou da corretora ou da app mas nunca dos dois. E assinala o
que merece um olhar: valores sem taxa de câmbio, posições sem custo declarado,
conversões cambiais excluídas, e resultados que a app derivou.

**Na primeira execução acusou uma coisa que era erro meu, não da app.** Afirmei
que o património e a página de Investimentos tinham de dar o mesmo valor de
carteira. Não têm: a página lista tudo o que tens, incluindo stablecoins e cash
na corretora, e o património só pode reclassificar até ao saldo que contém os
investimentos. A verificação passou a afirmar a direção — o património nunca
pode dizer mais investido do que existe listado — que é a que a app promete.

Fica por explicar uma diferença de 67,52 € entre as duas medidas de "exposto ao
mercado". Parte é o limite da Trade Republic, que declara 450,83 € investidos
contra 456,91 € listados. O resto está por contabilizar, e o auditor di-lo em
vez de fingir que está tudo bem.

### O que as verificações de contas apanharam

**1 585,53 € em contas arquivadas.** Quatro contas — TR 1000,00, Tr 452,76,
T212 100,00 e Interactive Brokers 32,77 — todas sem ligações, sem posições e sem
movimentos, todas arquivadas. O `getNetWorth` lê só contas ativas, portanto esse
dinheiro não está em total nenhum. Ou não existe e o saldo devia ser zero, ou
existe e as contas deviam estar ativas; nenhum dos dois se vê em ecrã nenhum.

O padrão diz o que provavelmente foram: nomes curtos (TR, Tr, T212), criadas em
agosto, e o saldo de 452,76 é quase o da Trade Republic real. São tentativas de
configuração deixadas para trás.

**Duas contas "Interactive Brokers", uma em EUR e outra em USD.** A de EUR está
arquivada, portanto não há dupla contagem — e o aviso de nomes repetidos só
dispara para contas **vivas**, porque um duplicado arquivado é o que uma
tentativa falhada deixa e ladrar por isso ensina as pessoas a ignorar o
auditor.

Uma mesma conta com duas moedas é a impressão digital dessa tentativa falhada:
foi criada antes de a plataforma dizer em que moeda reporta.

## Backup

- Exportação completa em JSON e CSV, 28 tabelas.
- Restauro com validação antes de escrever.
- Não deves ficar preso a esta app para chegares aos teus próprios dados.

## Outras

- Login com sessão por cookie e proteção de todas as rotas.
- Temas com variante clara e escura.
- **Modo privacidade** que esconde valores — para usar em público.
- Registo de auditoria do que a app fez.
- Sincronização agendada por `POST /api/sync` com segredo partilhado, para
  correr num servidor com o browser fechado.
- Docker Compose com Postgres para deploy.

---

## Construído entre 2 e 5 de setembro

Um bloco à parte porque foi muito de uma vez, e porque quase tudo aqui nasceu
de olhares para um ecrã e dizer *"isto está mal"* — não de testes, que
estiveram verdes o tempo todo.

**MEXC, spot e futuros.** A oitava plataforma, e a primeira em que o dinheiro
estava nos futuros: a carteira spot tinha 2,4 nano-USDT e a app mostrava 0,00
com uma ligação verde ao lado. Os futuros são outro host, outra assinatura e
outro envelope — e quatro factos que produzem números plausíveis quando
assumidos: `equity` já contém o `unrealized`, os volumes são contratos e não
moedas (BTC_USDT tem contractSize 0,0001), há quatro moedas de liquidação, e o
`realised` numa posição aberta é o resultado flutuante. As posições fechadas
viram histórico de trades. Detalhes no CLAUDE.md.

**Dinheiro a caminho.** Salário, reembolso, alguém que te deve — pontual ou
recorrente, a diferença é só a cadência. **Nada disto entra no património**, e
há um teste que falha se a tabela for lida por qualquer árbitro de um número
real. O campo da data segue a frequência: dia do mês para mensal, dia da semana
para semanal. Uma categoria de rendimento marcada como fixa sem nada agendado
é apontada na página, com o formulário pré-preenchido — porque uma categoria diz
*o quê*, não *quanto* nem *quando*.

**Conta por omissão.** Onde uma transação nova começa, guardada no
`app_settings`. Criada a conta "Dinheiro vivo" como padrão: é a única que
connector nenhum preenche, e escolher de uma lista de sete todas as vezes é
atrito no ecrã onde o atrito decide se a app é usada.

**Preço de entrada editável.** Em posições abertas e em saldos spot, guardado no
`position_meta` para sobreviver às sincronizações. A regra: **o número do venue
ganha a menos que a aritmética se prove contra ele primeiro**. Oito das dez
posições reproduzem ao cêntimo; IGLA e MVOL não, porque o P&L delas inclui o
movimento cambial desde a abertura — essas aceitam a entrada nova e mantêm o
resultado da plataforma, e o ecrã diz de quem é o número.

**Saldos spot agrupados por moeda**, com as contas por baixo. O total só é
afirmado numa moeda que todas as partes partilhem.

**Filtros nas transações**, com entrada e saída distinguidas por cor e sinal, e
totais separados — In, Out e Net. Um mês com 3 000 a entrar e 2 900 a sair não
é o mesmo que um com 100 a entrar e nada a sair.

**Histórico de trades só com posições fechadas.** Nove instrumentos só
comprados saíram: são holdings, não histórico. As conversões cambiais ficam,
porque a página já as explica separadamente e removê-las apagaria a explicação.
E o agrupamento por tipo de trade usa a classificação da posição, que sobrevive
ao fecho — 21 das 56 trades fechadas já vêm classificadas.

### Erros corrigidos, e o que tinham em comum

Quase todos eram **um zero a fazer-se passar por medição**, ou **um símbolo de
moeda afirmado sem base**:

- **Free cash tinha quatro definições**, três erradas. A página de buckets
  oferecia 736,28 € para atribuir a objetivos quando só 440,69 € estavam
  livres.
- **Preços de posições mostrados em euros** quando estavam em dólares — em
  todas as posições da Hyperliquid, IBKR e MEXC, e em duas do Trading 212.
- **A coluna Realized das playlists** só conseguia mostrar zero: lia o
  `realizedPnl` do holding, que só é escrito por uma venda feita à mão.
- **`?? 0` no realizado por instrumento**, que punha `0,00` ao lado de um
  vermelho e se lia como uma perda fechada.
- **Transações sem moeda** — `createTransfer` e `createInterestPayment`
  carimbavam tudo a EUR; 100 EUR foram somados a uma conta USD sem conversão.
- **Uma cobrança no dia 31** cortava para 28 de fevereiro e ficava presa no 28
  para sempre. Isto afetava as subscrições, não a funcionalidade nova.
- **Os preços nunca eram atualizados sozinhos.** Onze cotações com quinze dias,
  passado o `MAX_PRICE_AGE_DAYS` da própria app. A busca existia; faltava o
  agendamento, e o agendador vive no docker-compose que não estava a correr.
- **Um número de conta real da IBKR** estava num teste, num repositório
  público. Removido, com uma guarda que falha se voltar.

**Filtros deixaram de saltar para o topo** da página, e o formulário de
agrupamento deixou de descartar parâmetros que não estavam nos campos
escondidos.

# PARTE 2 — Tarefas centralizadas

A lista de trabalho foi consolidada em [TAREFAS.md](TAREFAS.md), em 15 de
setembro de 2026. Consultar lá correções, funcionalidades, evolução móvel,
estados e critérios de conclusão. Não manter pendentes neste catálogo.

---

# PARTE 3 — Notas técnicas para o futuro

Coisas que custaram tempo a descobrir e que vale a pena não redescobrir.

**Um ficheiro `"use server"` só pode exportar funções async.** Um único
`export const` invalida silenciosamente *todos* os exports do módulo. O `tsc`
não apanha. Só o `next build` apanha.

**Nunca escrevas uma migration à mão.** O `drizzle-kit migrate` aplica o que
está listado em `drizzle/meta/_journal.json`. Um ficheiro sem entrada no journal
é ignorado **em silêncio**, e a app rebenta em runtime longe do erro. Corre
`npx drizzle-kit generate`.

**As bibliotecas em `src/lib/` não tocam na base de dados.** É por isso que há
1592 testes sem precisar de Postgres. As queries ficam em `src/actions/`.

**`balancesAreSeparatePool`** é o campo que impede a quinta variante do erro de
contagem dupla. Cada connector declara se os saldos que devolve estão *fora* do
equity ou já *dentro* dele. A Bybit unificada tem-nos dentro; somar os dois
duplicava o dinheiro.

**A âncora dos testes é a realidade, não a minha aritmética.** Três vezes
durante o desenvolvimento um teste falhou e o código estava certo — era a minha
expectativa que estava mal. Quando um teste falha, verifica primeiro qual dos
dois lados está errado.

**Os testes não apanham este tipo de erro.** Vale a pena olhar para isto de
frente: durante a semana de 21 a 23 de agosto foram encontrados e corrigidos
cerca de dez números errados no ecrã — o HYPE a valer 0,09 em vez de 76, dólares
mostrados como euros, margem a dizer 149 € em vez de 9 €, a Análise a mostrar um
terço da carteira. **Os 1592 testes estavam todos verdes o tempo todo.**

Nenhum foi apanhado por um teste. Todos foram apanhados da mesma maneira:
alguém abriu um ecrã, olhou para um número e disse *isto está mal*. Os testes
protegem contra regressões no que já se percebeu; não descobrem o que ainda
ninguém percebeu. Dados reais num ecrã é que fazem isso.

**Nunca emparelhes dois arrays por posição quando ambos têm identificador.** O
`spotMetaAndAssetCtxs` da Hyperliquid devolve `[meta, contextos]` e é natural
assumir que `contextos[i]` descreve `universe[i]`. Não descreve — nem sequer têm
o mesmo tamanho (326 contra 717 numa resposta real). Cada contexto diz a que par
pertence no campo `coin`. Ler por posição avaliou o HYPE a 0,092721 quando o par
dele dizia 76,51, e desviou todos os outros tokens spot pelo mesmo deslocamento.

**Um zero de uma API pode significar "não aplicável".** Numa conta unificada da
Hyperliquid a sub-conta de perps não tem colateral próprio — está tudo no spot —
por isso o `withdrawable` responde `0.0`. Lido como medição, declarou a carteira
inteira empenhada: 149,29 € de margem contra uma posição que prendia 9,15 €.
Duas vezes na mesma semana, no mesmo connector, um zero passou por medição.

**Converter antes de somar: já vai em dez sítios.** A conta ao adicionar uma
soma nunca é "são a mesma moeda?" mas "o que as converte?". Os últimos cinco
estavam todos no mesmo ficheiro, incluindo um denominador de yield — uma
percentagem errada com ar perfeitamente normal.

**Um token de CSS usado em qualquer sítio tem de existir em todos os temas.** O
`--border-strong` estava definido em três dos oito temas. Nos outros cinco as
bordas que o usavam caíam para `currentColor` — uma linha de base de gráfico
desenhada na cor do texto.

**Um número certo com dados errados continua errado.** O TWR deu +8091% e a
matemática estava impecável — a série de valor é que começava no dia em que as
contas foram ligadas. A lição não é "verificar a fórmula", é que uma fórmula
correta alimentada por dados que não a suportam produz exatamente aquilo que
ninguém deteta: um número plausível. Quando uma métrica depende de histórico,
escreve o guarda **antes** de a mostrares.

**Antes de mexer num árbitro, lê os testes dele.** Os passivos entraram no
`networth.ts` sem partir nenhum dos 26 testes existentes, e isso não foi sorte:
os passivos entram a zero por omissão, e essa foi a restrição de desenho. Os
testes daquele ficheiro guardam decisões que não se veem no código.

**`md:hidden` não funciona num `.icon-btn`.** O `globals.css` define
`display: inline-flex` depois do `@import "tailwindcss"`; à mesma
especificidade, a regra mais tardia ganha e a utilidade é ignorada em silêncio.
Põe a variante num invólucro. Qualquer utilidade de `display` nessas classes bate
na mesma parede.

**O hot reload pode deixar um módulo velho em memória.** Uma gaveta de navegação
pareceu completamente morta durante minutos — o botão existia, nada por cima, e
o clique não fazia nada — porque o botão e o provider estavam a ler contextos
diferentes. Se acrescentares um contexto e ele parecer não funcionar, recarrega
antes de procurar o bug.

**O `proxy.ts` bloqueia mais do que julgas.** O manifest, o service worker, a
página offline e os ícones devolviam 307 para o login, o que impedia a instalação
por completo. Ao acrescentar qualquer ficheiro estático que o browser vá buscar
fora de uma sessão, confirma que passa.

**Uma migration pode ter corrido sem estar no journal.** Uma tabela foi dada
como nunca criada e tinha 107 linhas reais lá dentro. O `drizzle-kit migrate`
recusou-se com `42P07` em vez de fazer alguma coisa destrutiva, e foi só por
isso que se apanhou antes dos dados. Confirma sempre contra a base de dados, não
contra o histórico de ficheiros.

---

# PARTE 4 — Publicar

> **Nota de 21/12/2026.** Esta parte descreve a análise de setembro.
> O site já admite várias pessoas. Para bancos, prevalece a
> [avaliação F38](docs/OPEN_BANKING.md), incluindo as condições para o piloto
> pessoal e a avaliação separada de uma eventual oferta ao público.

Escrito a 5 de setembro de 2026, depois de uma conversa longa sobre lojas,
licenças e agregadores. Está aqui para não voltarmos a discutir do zero, e
sobretudo para não repetirmos as conclusões erradas a que se chega quando se
pergunta a quem não abriu o código.

## A pergunta que decide tudo, e ainda não tem resposta

**Ninguém além do autor alguma vez usou esta app.**

Todos os caminhos abaixo custam semanas ou meses, e todos assumem que alguém a
quer. Isso não está demonstrado. O passo mais barato que produz informação a
sério é pôr cinco pessoas com o mesmo problema — várias corretoras, cripto,
multi-moeda — a chegar sozinhas a um ecrã com os seus números.

Onde travarem é o que há a construir. Se ninguém perguntar *"tens uma versão
que não precise de instalar?"*, isso também é uma resposta, e poupa meses.

## Já é publicável hoje, num sentido

O repositório é público e AGPL. Qualquer pessoa faz `git clone`, preenche
quatro segredos e corre `docker compose up -d --build` — migrations e seed
correm no arranque. Funcionalidades todas, connectors incluídos, na máquina
dela. A responsabilidade depende do serviço efetivamente prestado.

Falta divulgação, não código: descrição e *topics* no GitHub, capturas de ecrã
no README, e mostrá-lo onde essas pessoas estão.

## Os três caminhos

**1. Local + CSV, sem credenciais.** Responsabilidade mínima, lojas fáceis, e
perde a sincronização automática — que é a parte mais trabalhosa e mais
distintiva do que existe.

**2. Servidor com sincronização (o que existe).** Guarda chaves de API de
contas reais. Exige empresa, segurança a sério e seguro. Maior valor, e o risco
é assimétrico: o lado bom é uma subscrição, o lado mau é perder credenciais de
contas de investimento de outras pessoas.

**3. Open source, cada um aloja a sua.** O utilizador gere a instalação.
O modelo exige verificar os termos de cada fornecedor e o papel do operador.

Em setembro foi descartada a hipótese de oferecer Open Banking no plano
Premium e manter a instalação local gratuita. Os movimentos bancários podem
revelar hábitos e informação sensível sobre uma pessoa. A avaliação F38
mantém a oferta pública em aberto e propõe testar primeiro o uso pessoal.

## O plano escolhido: lojas sem licenças

Posições à mão, preços públicos, sem credenciais guardadas. É bom porque **sem
chaves de API o pior caso de uma falha deixa de ser catastrófico**: alguém vê
que tens 12 000 € em ETFs, em vez de ter acesso à tua conta da Binance.

Por ordem, e o caminho crítico são os dois primeiros:

**1. Interruptor dos connectors** — meio dia. Uma variável de ambiente que
esconde as ligações, para a mesma base de código servir a instância completa e
a versão das lojas sem fork. É o que permite usar a app durante uma semana como
um utilizador das lojas a teria, e responder à pergunta que decide o resto:
*ainda vale a pena sem sincronização?*

**2. Preços de cripto sem credenciais** — um dia. A CoinGecko tem API pública
com termos. Sem isto, quem puser 0,5 BTC à mão não o vê valorizado: as fontes
atuais cobrem ações e ETFs bem, cripto por acaso.

**3. Multi-utilizador** — semanas, e o trabalho mais perigoso que este código
pode receber. 43 tabelas sem dono, 229 consultas sem filtro; um filtro esquecido
mostra as finanças de uma pessoa a outra. Ver também a Parte 2, onde já estava
listado.

**4. Autenticação a sério** — registo, recuperação, sessões revogáveis, limite
de tentativas. Hoje é uma palavra-passe com tentativas infinitas e um cookie de
30 dias que não se consegue revogar.

**5. Site com política de privacidade** — pequeno, e **requisito de submissão**
nas duas lojas. Sem URL de política de privacidade não se submete.

**6. Invólucros** — Play aceita a PWA via TWA, caminho curto. A Apple exige
Capacitor e rejeita o que pareça só um site.

**7. Contas de programador** — Google paga-se uma vez, Apple é anual, e a Apple
exige entidade legal para várias categorias financeiras.

Já feito: a PWA está pronta para loja (manifest completo, ícones nos três
tamanhos incluindo maskable, atalhos), os preços automáticos funcionam sem
credenciais, e o README leva um estranho do clone à app a correr.

## Alternativas avaliadas e postas de lado

**TradingView como fonte de preços.** Não serve, e não é por esforço: não tem
API de preços pública. Os widgets desenham um gráfico dentro de um iframe e o
número **não se consegue ler** para dentro da app; a Charting Library é só o
desenho e exige que sejas tu a fornecer os dados. Serve como decoração ao lado
do teu número, nunca como fonte dele — e nesse caso tem de dizer de onde vem o
preço dele, ou os dois vão discordar.

**Agregadores (Tink, TrueLayer, Yapily, Salt Edge).** Uma API pode dar acesso
técnico a bancos. O contrato deve esclarecer quem presta o serviço regulado
ao utilizador e que obrigações tem o Money OS. Comparar a cobertura efetiva,
o tratamento de dados e as condições comerciais com a procura pelo produto.

**Duas apps, iniciante e avançada.** Duplica exatamente aquilo em que este
projeto falha mais — o mesmo número calculado em dois sítios, treze vezes até
hoje — e "iniciante" e "avançado" não são pessoas: são estados da mesma pessoa
em assuntos diferentes. O que varia é quanto já foi configurado, e a app já
revela conforme os dados. O problema real são 17 entradas de menu com o mesmo
peso, e a solução é esconder o que não tem dados, não uma segunda base de
código.

## Como se ganha dinheiro com isto

Sem ilusões, e nenhuma destas dispensa a validação acima.

**Versão alojada** é a única com receita a sério: corres tu para quem não quer
instalar, o código continua aberto, vendes conveniência. Custa todo o trabalho
dos pontos 3 e 4.

**Licenciamento duplo** é real — a AGPL obriga quem ofereça isto como serviço a
abrir as alterações, e vende-se licença comercial a quem não queira. Depende de
aparecer alguém com interesse comercial.

**Patrocínios** dão dezenas de euros por mês com tração real. Não é rendimento.

**Instalação e suporte pagos** são receita imediata sem guardares dados de
ninguém. Mercado pequeno.

E uma coisa desconfortável: **a melhor característica desta app é difícil de
vender.** "Recusa-se a dizer um número que não consegue justificar" é um
argumento de qualidade, não uma funcionalidade atrás de um paywall. O que se
cobra é conveniência — alojamento, sincronização, mais integrações.
