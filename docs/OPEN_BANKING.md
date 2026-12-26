# Open Banking no Money OS

**Decisão proposta em 21 de dezembro de 2026 · Portugal e EEE · revisão `cbddcae`**

Começar por **um piloto privado no PC do proprietário**, com a Enable Banking
como primeira candidata. Testar uma conta à ordem em euros e comparar um
extrato completo com os movimentos lidos. Manter o CSV e o registo manual para
todos. Avaliar uma oferta pública separadamente, com um parceiro habilitado e
condições comerciais confirmadas.

O projeto continua sem ligação bancária ativa; a das contas reais do dono está preparada
e desligada (entrega F). O estado e as prioridades estão
em [TAREFAS.md, F38](../TAREFAS.md). A [especificação para o Claude Code](OPEN_BANKING_CLAUDE_CODE.md)
define a primeira entrega e os critérios de aceitação.

## 1. O que muda consoante quem usa

| Cenário | Quem liga a conta | Decisão |
|---|---|---|
| Piloto pessoal | Só o proprietário, com as suas contas previamente autorizadas para a sua aplicação | Melhor primeiro passo se o fornecedor aceitar o uso e o banco estiver coberto |
| Família, amigos ou beta fechada | Outras pessoas ligam contas próprias | Tratar como serviço a terceiros. Um convite, poucos utilizadores ou preço zero não resolvem o enquadramento |
| Instalações independentes | Cada pessoa aloja a sua cópia e contrata diretamente o fornecedor | Avaliar os termos de cada aplicação e o papel efetivo do Money OS. Não distribuir a chave do dono nem centralizar sessões |
| Site e app para todos | Cada cliente dá autorização individual num fluxo suportado pelo parceiro | Priorizar uma proposta em que o parceiro assume claramente o serviço regulado. Exigir contrato e análise jurídica do fluxo |
| Prestação direta pelo Money OS | O operador presta informação sobre contas em nome próprio | Estudar o registo próprio apenas se a procura e os recursos justificarem a operação regulada |

A distinção prática é **quem presta o serviço e a quem**, quem obtém o
consentimento, quem acede às contas e quem controla o uso posterior dos dados.
A opção de cada pessoa trazer a sua chave para o mesmo site alojado também
carece de análise. Uma subscrição Premium muda as receitas, não a classificação
da atividade.

**O que vale a pena preparar já para todos.** Separar o código que comunica
com cada fornecedor das regras de conciliação e associar cada operação ao
utilizador autenticado. Assim, os testes e as regras de importação podem ser
reutilizados se um dia mudar o fornecedor ou o público. Adiar contas de
terceiros, gestão de subscrições e infraestrutura de sincronização partilhada.

## 2. Por que vale a pena reabrir a decisão

A análise histórica em [FEATURES.md](../FEATURES.md) dava prioridade a
investimentos e cripto. A [primeira edição pública](PRIMEIRO_LANCAMENTO.md)
concentra-se em despesas, saldos e orçamentos. Aqui, evitar escrever cada compra
é uma vantagem concreta. A prova de valor é conseguir fechar o mês com menos
trabalho e os mesmos totais do extrato.

A informação sobre contas (AIS) pode dar acesso a contas de pagamento
acessíveis em linha, aos saldos disponibilizados e aos respetivos movimentos.
A cobertura varia com a entidade, o país, o produto e o tipo de cliente.
Não prometer cartões, poupanças, créditos ou histórico ilimitado. Para a
[Trade Republic](trade-republic.md), um movimento de caixa não identifica
compras, quantidades, ISIN, preço ou carteira. Manter o extrato de títulos.
Ficam fora do âmbito a iniciação de pagamentos (PIS), ordens, transferências
bancárias reais, leitura de SMS e automatização do login do banco.

### Só para mim pode ter dois significados

Segundo [Fora de casa](FORA_DE_CASA.md), o PC e a Vercel podem usar a mesma
base Neon. O isolamento por utilizador protege as linhas de outras pessoas,
mas os movimentos gravados no PC podem ficar disponíveis na nuvem ao próprio
titular e entrar nos backups do serviço. Confirmar a instalação real sem
imprimir endereços de ligação ou segredos.

- **Quero manter tudo no PC.** Usar uma base local separada, sem réplica na
  Neon, e proteger as cópias de segurança. É o ponto de partida recomendado.
  O banco e o fornecedor continuam a participar na consulta.
- **Quero ver no telemóvel os movimentos importados em casa.** Só depois de
  aceitar expressamente a gravação no alojamento partilhado e verificar os
  termos do fornecedor, a privacidade, o restauro e o isolamento. A chave de
  aplicação e a sessão bancária continuam fora da Vercel. O PC desligado
  implica ausência de novas leituras locais.

## 3. Comparação dos caminhos de acesso

As fontes técnicas abaixo foram consultadas em revisões fixas. Os portais
comerciais e os textos legais oficiais recusaram acesso nesta sessão (HTTP
403 da rede). Os exemplos mostram como integrar uma API. Preço, elegibilidade
de particulares, cobertura em Portugal, licença territorial e condições
atuais de produção continuam por confirmar. Não foram usadas contas reais.

| Opção | Evidência encontrada | O que decidir com o fornecedor |
|---|---|---|
| **Enable Banking** | [Exemplo oficial de AIS][eb] com descoberta de bancos, autorização, sessão, saldo e movimentos paginados. O [guia do Firefly III][ff] descreve um modo restrito gratuito e contas pré-ligadas | Confirmar que aceita hoje novos particulares em Portugal, limites, duração, uso continuado, callback HTTPS privado e armazenamento. Pedir proposta separada para terceiros |
| **Yapily** | A [especificação oficial v13][ya] expõe instituições, consentimento alojado, consulta de movimentos e eliminação de consentimento | Comparar uma proposta de Yapily Connect com a da Enable Banking. Pedir entidade regulada, países, bancos de retalho e responsabilidades em caso de incidente |
| **Salt Edge** | O [exemplo oficial v6][se] cria um cliente e uma sessão com permissões de contas e movimentos | Obter terceira proposta se cobertura, custos mínimos ou obrigações das outras duas inviabilizarem o lançamento |
| **GoCardless Bank Account Data / Nordigen** | [Actual Budget][ab] reporta o fim de novas adesões desde julho de 2025. O [Firefly III][ffproviders] recomenda as instruções a clientes existentes | Não depender desta via para uma adesão nova sem confirmação escrita de reabertura e continuidade |
| **Integração direta, incluindo SIBS API Market** | Uma plataforma de APIs pode facilitar a ligação técnica a bancos portugueses | Verificar requisitos para produção, certificados e identidade do prestador. Não pressupor acesso de particulares ou dispensa de registo |
| **CSV atual** | [Importação existente](IMPORTACOES_RESTAURO.md) com pré-visualização, limites, deteção de repetição e anulação | Manter disponível durante o piloto, nas indisponibilidades do banco e para quem não quer ligar contas |

**Escolha para o piloto.** A Enable Banking combina um fluxo documentado por
outros projetos pessoais com trabalho anterior do Money OS. O modo restrito
descrito pelo Firefly III exige primeiro ligar as contas no painel do
fornecedor. Pode haver autorização válida e zero contas devolvidas se faltar
esse passo. O guia distingue HTTP de testes e HTTPS de produção. Verificar os
requisitos atuais antes de escolher o endereço de retorno. O exemplo oficial
usa um banco finlandês. Não demonstra cobertura de um banco português.

**Escolha para o público.** A lista curta inicial é Enable Banking e Yapily,
com o mesmo questionário e os mesmos bancos de teste. A melhor proposta pode
ser diferente da escolhida para uso pessoal. Excluir propostas sem definição
escrita do papel regulado, sem suporte ao país de lançamento ou sem dados
suficientes para reconciliar movimentos. Entre as restantes, pesar cobertura
dos bancos pedidos, fiabilidade, simplicidade do consentimento, custo total
e facilidade de saída. Não contratar um mínimo mensal antes de medir procura.

### Prova de cobertura em Portugal

No portal do fornecedor confirmar primeiro a elegibilidade. Na aplicação
correta, consultar o catálogo de instituições para `PT`, clientes particulares
e AIS. Identificar a entidade e o produto exatos. Uma marca pode ter várias
entidades, países de IBAN ou interfaces para empresas e particulares.

Usar esta ficha por banco. Não colocar no Git nomes de titulares, IBAN,
identificadores de sessão ou exemplos reais de movimentos.

| Campo da ficha | Evidência mínima |
|---|---|
| Instituição, país, tipo de conta e moeda | Entrada do catálogo da aplicação, data e capacidades declaradas |
| Autorização | Redirecionamento aceite, autenticação no banco, regresso ao PC e conta esperada |
| Histórico | Datas mínima e máxima, páginas, lacunas, estados e referências estáveis em duas leituras |
| Saldos | Tipo contabilístico ou disponível, sinal, moeda, data de referência e comparação com o banco |
| Operação | Validade devolvida, revogação, nova autorização, quotas, intervalo e indisponibilidades |
| Resultado | Confirmado em sandbox, confirmado com autorização real, incompatível ou por confirmar |

Um banco só passa de candidato a suportado quando o fluxo real for verificado.
Se o primeiro não funcionar, registar a limitação e manter o CSV. Testar outra
instituição ou fornecedor antes de aumentar o âmbito.

## 4. Condições legais a validar antes de utilizar dados reais

Este enquadramento orienta a decisão de produto. A versão consolidada das
normas e a aplicação ao operador concreto exigem verificação jurídica.
Verificar também a entrada em aplicação e as regras de transição de alterações
europeias, incluindo PSD3 e PSR, na data do lançamento.

- **Prestação regulada.** A [PSD2][psd] define o serviço de informação sobre
  contas no artigo 4.º, ponto 16, e no anexo I, ponto 8. O artigo 33.º prevê
  um regime de registo para quem presta exclusivamente AIS. O artigo 5.º,
  n.º 3, trata do seguro de responsabilidade civil profissional ou garantia
  equivalente. Em Portugal, consultar o [Decreto-Lei n.º 91/2018][pt] na
  redação em vigor. Verificar a entidade, os serviços e o direito de operar em
  Portugal junto do [Banco de Portugal][bdp] e no [registo da EBA][eba].
- **Responsabilidades.** Um fornecedor de tecnologia e um prestador regulado
  podem vender APIs semelhantes. Pedir um diagrama contratual que identifique
  quem presta AIS ao utilizador, quem lhe apresenta os termos, se o Money OS é
  agente, subcontratante técnico, destinatário dos dados ou prestador em nome
  próprio, e que registos, notificações e seguros são necessários. Validar o
  modelo com apoio jurídico antes de aceitar contas de terceiros.
- **Autorização.** O artigo 67.º da PSD2 enquadra o consentimento explícito,
  as contas designadas, o acesso seguro e a finalidade solicitada. Pedir
  apenas leitura e permitir desligar. O utilizador autentica-se no banco.
  Não recolher nomes de utilizador do banco, palavras-passe, PIN ou códigos
  de autenticação forte.
- **Prazos distintos.** O artigo 10.º-A das [normas de autenticação][rts],
  introduzido pelo [Regulamento 2022/2360][sca], prevê 180 dias em situações
  delimitadas de renovação da autenticação forte. A referência a 90 dias de
  movimentos para determinada dispensa não fixa o histórico máximo da API.
  A validade do consentimento, a sessão do fornecedor e uma nova exigência de
  autenticação do banco são eventos distintos. Usar as datas e erros reais.
- **Sincronização em segundo plano.** O artigo 36.º, n.º 5, das mesmas normas
  estabelece, em regra, até quatro acessos em 24 horas sem pedido ativo do
  utilizador, salvo frequência superior acordada nas condições previstas.
  Confirmar a unidade de contagem, paginação, novas tentativas e limites mais
  baixos por banco. O ciclo doméstico de 15 minutos não serve de autorização.
- **Dados pessoais.** Separar consentimento PSD2 e fundamento de tratamento
  no [RGPD][gdpr]. Documentar finalidades, minimização, base jurídica, papéis,
  prazos, direitos, subcontratantes, transferências internacionais e resposta a
  incidentes. Avaliar dados de terceiros nas descrições e inferências sensíveis,
  a necessidade de avaliação de impacto e as [orientações 06/2020 do CEPD][edpb].
  Não assumir que a exceção doméstica se estende ao operador do site.
  Seguir a [checklist de segurança](LEGAL_SECURITY_CHECKLIST.md).

## 5. Quando faz sentido abrir a todos

**Prova de valor pessoal.** Em pelo menos um mês de extrato, comparar número
de movimentos contabilizados, soma de débitos, soma de créditos e saldo à
mesma data, por moeda. Repetir a leitura e confirmar que não cria duplicados.
Medir tempo gasto a corrigir, diferenças por explicar, recusas e reconexões.
Uma diferença sem explicação impede a importação automática.

**Prova de procura.** Perguntar aos testadores que bancos e produtos usam,
quanto tempo perdem a importar e se pagariam pela ligação. Usar um protótipo
com dados fictícios. Não recolher extratos, chaves ou IBAN para medir procura.

**Prova económica.** Pedir cotações para 25, 100 e 1 000 pessoas ligadas, com
uma e duas ligações por pessoa. Distinguir preço por utilizador, ligação,
conta e chamada. Perguntar se reconexões, consultas falhadas, histórico e
ambiente de teste são faturados. Incluir mínimos, compromisso anual, suporte,
custos iniciais, infraestrutura e operações de conformidade.

Exemplo de cálculo, sem supor uma tarifa de mercado. Se o mínimo absorve o
consumo, o custo mensal do fornecedor é o maior entre o mínimo e o consumo.
Se a mensalidade é adicional, somam-se ambos. Dividir o custo total mensal
pelos clientes **pagantes** e comparar com a receita líquida por cliente após
impostos, loja e pagamentos. Repetir com metade das adesões previstas. Uma
ligação gratuita para o cliente implica financiar esse custo por outra via.

### Pedido de informação pronto para enviar

> Estamos a avaliar uma aplicação de finanças pessoais, inicialmente em
> Portugal, apenas para leitura de contas de pagamento, saldos e movimentos.
> Aceitam um particular para uso exclusivamente próprio em produção restrita?
> Quais são os limites, custos e condições de armazenamento local e na nuvem?
> É aceite um retorno HTTPS privado no PC e que bancos de retalho suportam?
>
> Numa segunda fase, aceitam uma aplicação alojada com vários consumidores
> em Portugal? Quem presta AIS perante o utilizador, sob que entidade e registo,
> e que obrigações ficam com o operador da app? Existe um fluxo alojado de
> consentimento, renovação e revogação? Podem partilhar cobertura por banco,
> quotas, histórico, estabilidade de identificadores, acordo de tratamento,
> localização, retenção, eliminação, apoio em incidentes e proposta para os
> cenários de 25, 100 e 1 000 utilizadores, com uma ou duas ligações por pessoa?

A decisão pública exige respostas documentadas, avaliação jurídica, testes
de isolamento e recuperação, política de privacidade e declarações da loja
atualizadas e custos sustentáveis. Sem estes elementos, manter o piloto privado.

## Fontes e limites da pesquisa

**Consultadas diretamente em 21/12/2026.** [Enable Banking, exemplo Python][eb]
e [exemplo JavaScript][ebjs], [Yapily OpenAPI][ya], [Salt Edge v6][se],
[Firefly III][ff], [comparação de fornecedores][ffproviders], [Actual Budget][ab]
e [casos de reconciliação do Sure][sure]. As implementações de terceiros
servem como evidência técnica e hipóteses para testes. Não validam os termos
atuais de adesão.

**Para confirmação direta.** [Documentação da Enable Banking](https://enablebanking.com/docs/),
[painel de aplicações](https://enablebanking.com/cp/applications),
[Yapily](https://www.yapily.com/), [Salt Edge](https://www.saltedge.com/),
[SIBS API Market](https://www.sibsapimarket.com/) e os textos e registos
oficiais ligados na secção 4. Registar data, versão e resposta comercial em
local privado. No repositório, guardar apenas conclusões sem dados pessoais.

[eb]: https://github.com/enablebanking/enablebanking-api-samples/blob/7a16788840c42b63c305652f8ea29ab69207db25/python_example/account_information.py
[ebjs]: https://github.com/enablebanking/enablebanking-api-samples/blob/7a16788840c42b63c305652f8ea29ab69207db25/js_example/accountInformation.js
[ya]: https://github.com/yapily/yapily-openapi/blob/6842fdfcbf01eacebf1fd24531836bbd8a8dd879/openapi.json
[se]: https://github.com/saltedge/saltedge-examples/blob/8f0249946e96ab262903e33d005527300892967d/node/saltedge.js
[ff]: https://github.com/firefly-iii/docs/blob/4d63a9824d9ad446f354dd2ee4243f392e65ac2a/docs/docs/tutorials/data-importer/eb.md
[ffproviders]: https://github.com/firefly-iii/docs/blob/4d63a9824d9ad446f354dd2ee4243f392e65ac2a/docs/docs/how-to/data-importer/import/third-party-providers.md
[ab]: https://github.com/actualbudget/docs/blob/8ad6e1440cb9ff78926f708cdd14d17a62a13792/docs/advanced/bank-sync/gocardless.md
[sure]: https://github.com/we-promise/sure/tree/2df72363ab0cead428b95bc2ce1dca17e23908cf/test/models/enable_banking_item
[psd]: https://eur-lex.europa.eu/eli/dir/2015/2366/oj/por
[rts]: https://eur-lex.europa.eu/eli/reg_del/2018/389/oj/por
[sca]: https://eur-lex.europa.eu/eli/reg_del/2022/2360/oj/por
[pt]: https://data.dre.pt/eli/dec-lei/91/2018/11/12/p/dre/pt/html
[bdp]: https://www.bportugal.pt/
[eba]: https://euclid.eba.europa.eu/register/pir/search
[gdpr]: https://eur-lex.europa.eu/eli/reg/2016/679/oj/por
[edpb]: https://www.edpb.europa.eu/our-work-tools/our-documents/guidelines/guidelines-062020-interplay-second-payment-services-directive_en
