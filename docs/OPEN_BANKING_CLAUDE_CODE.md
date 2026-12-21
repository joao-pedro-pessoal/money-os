# F38 · Guia de implementação para o Claude Code

Proposta de 21/12/2026 para a revisão `cbddcae`. Consultar a
[decisão e investigação](OPEN_BANKING.md) e o estado em [TAREFAS.md](../TAREFAS.md).
Os nomes de módulos, rotas e variáveis bancárias abaixo são propostas.
Esta documentação não ativa nenhuma integração.

## Pedido para copiar para o Claude Code

> Lê AGENTS.md, CLAUDE.md, TAREFAS.md (F38), docs/OPEN_BANKING.md e
> docs/OPEN_BANKING_CLAUDE_CODE.md. Implementa apenas a entrega A, uma
> pré-visualização bancária privada para o dono na cópia de casa, desligada
> por omissão, com dados fictícios e testes. Verifica primeiro se existe
> wip/enable-banking e relata o que se aproveita. Não mudes de ramo nem
> importes o ramo em bloco. Mantém CSV, corretoras, site publicado, Android
> e mobile intactos. Não uses dados reais, credenciais, base partilhada,
> migrações em produção, pagamentos ou sincronização agendada. Testa o
> isolamento com duas pessoas e ambas as edições. Atualiza F38 com evidência
> e entrega instruções de teste local em português. Para antes da entrega B.
> Não faças push, merge ou deploy.

## 1. Contrato das entregas

| Entrega | O que o dono consegue fazer | Limite da entrega |
|---|---|---|
| **A · Simulação** | Abrir Importar → Banco, selecionar um banco fictício, simular consentimento, escolher uma conta e rever saldos, movimentos e conflitos | Sem chamadas externas, sem chaves, sem alterações de esquema ou gravações financeiras. Testar com base de desenvolvimento isolada |
| **B · Consulta privada** | Repetir com o fornecedor em sandbox. Depois de confirmar condições e obter autorização específica, validar uma conta real do dono no PC | Um banco, uma conta à ordem EUR, só leitura iniciada pelo dono, sem gravar movimentos. Confirmar cancelamento e revogação |
| **C · Importação pessoal** | Ligar a uma conta existente, escolher data inicial, confirmar movimentos e reconciliar saldo | Nova decisão para persistir dados. Transação atómica, repetição segura, anulação e restauro verificados. Começar com base local |
| **D · Atualização privada** | Com o PC ligado, obter novas propostas de movimentos dentro das quotas | Só após validação de C e confirmação dos limites. Sem aprovação automática de movimentos ambíguos |
| **Oferta pública** | Cada utilizador gere o seu próprio consentimento | Projeto distinto, sujeito às condições da secção 8. Não implementar um modo universal nesta série de entregas |

Cada etapa posterior pressupõe pedido explícito para essa etapa. Se não houver
conta de fornecedor, A deve continuar completamente demonstrável. Manter
a edição publicada com o comportamento atual tanto em `money` como em `full`.

## 2. Reconhecimento no repositório

No checkout que o utilizador indicar, preservar alterações e identificar
primeiro a revisão. Estes comandos de inspeção não mudam a árvore de trabalho.

```sh
git status --short --branch
git rev-parse HEAD
git branch --list wip/enable-banking
git branch --remotes --list "*/wip/enable-banking"
```

Se existir localmente, usar `git diff --stat HEAD...wip/enable-banking` e
`git diff --name-status HEAD...wip/enable-banking`. Comparar apenas os ficheiros
fonte relevantes, sem abrir segredos. A nota de setembro menciona conector e
sincronização parciais, sem ecrãs nem ensaio real. O ramo não foi encontrado
no checkout da nuvem nem nas referências remotas consultadas. Reavaliar
autenticação, quotas, nomes de campos e isolamento, que evoluíram entretanto.
Se o ramo não existir, partir do contrato abaixo.

| Ponto de entrada atual | Consequência para F38 |
|---|---|
| [Esquema](../src/db/schema.ts) e [migração 0049](../drizzle/0049_safe_eddie_brock.sql) | Já há origem `bank`, `transactions.externalId`, `encryptedSession`, `bankAccountUid`, `bankName`, `consentUntil` e `bankImportFrom`. O campo de ID não garante unicidade. Não recriar colunas nem editar a migração |
| [Importação CSV](../src/actions/importService.ts) e [rota de upload](../src/app/api/import/bank/route.ts) | `/api/import/bank` já processa ficheiros. Reservar `/api/banking/…` para AIS. O CSV compara data, valor e descrição e pode ajustar o saldo. Copiar essa lógica literalmente perderia duas despesas iguais ou contaria saldo duas vezes |
| [Sessão](../src/actions/session.ts), [autorização](../src/actions/requestSession.ts) e [edição](../src/actions/releaseEdition.ts) | `currentUserId(OWNER_USER_ID)` verifica identidade e revogação. `requireServerSession()` aceita também trabalho interno. `investmentsFor` e `OWNER_FULL_EDITION` não dão permissão bancária |
| [Ligações](../src/actions/connections.ts), [totais](../src/actions/platformTotals.ts) e [agendador](../src/app/api/sync/route.ts) | O lote percorre ligações ativas, depende de investimentos e trata as entradas como plataformas com capital e margem. Uma ligação bancária vazia poderia alterar a leitura do saldo. Não a acrescentar ao seletor de corretoras |
| [Cifra](../src/lib/crypto/index.ts), [exportação](../src/actions/export.ts) e [tabelas de backup](../src/lib/backup/index.ts) | `secretLockedHere` só considera segredo e passphrase. `listConnections` retira a sessão da resposta, mas `exportAllData` seleciona as linhas integrais de `accountConnections`. Não guardar uma sessão bancária nessa tabela |
| [Restauro](../src/actions/backupService.ts), [contas](../src/actions/accounts.ts) e [eliminação de utilizador](../src/actions/auth.ts) | Prever importações em curso, contas vazias ligadas, substituição de linhas, perda de acesso e revogação no fornecedor |
| [Cliente PostgreSQL](../src/db/client.ts) e [testes RLS](../src/lib/__tests__/row-security.test.ts) | As regras de isolamento continuam obrigatórias para dados exclusivos do dono. Um identificador de uma conta de outra pessoa nunca concede acesso |

## 3. Entrega A em detalhe

### Configuração proposta, apenas no servidor

| Opção | Comportamento |
|---|---|
| `BANKING_MODE` | Ausente ou `disabled` desliga. Só aceitar `owner`. Qualquer outro valor, incluindo `enabled`, falha fechado |
| `BANKING_PROVIDER` | Em A, só `fixture`. Em B, admitir `enable_banking` após validação do ambiente |
| `BANKING_ENV` | Em A, apenas `test`. Em B, separar `sandbox` de `restricted` com aplicações e chaves diferentes. Nunca passar de uma para outra por falha |
| `BANKING_ORIGIN` | Origem local exata, definida no servidor. Em A usar loopback. Em B verificar HTTPS, certificado de confiança e endereço de retorno pré-registado |
| `ENABLE_BANKING_APP_ID` e `ENABLE_BANKING_PRIVATE_KEY_PATH` | Só em B, no processo privado do PC. PEM fora do checkout e das cópias de segurança comuns, com permissões só para o utilizador do PC |

Não usar `NEXT_PUBLIC_`, preferências do browser ou variáveis de edição como
prova de autorização. A ausência da configuração local deve manter o produto
operacional sem bancos. Recusar em Vercel, compilações públicas e ambientes
não reconhecidos, mesmo que o pedido apresente um cabeçalho `Host` local.
Confirmar um sinal de instalação privada configurado no servidor e a origem
permitida. Não confiar em `X-Forwarded-Host` arbitrário. Não publicar o
servidor doméstico na Internet para receber callbacks.

### Fluxo e fronteiras

1. Criar uma função interna de autorização, por exemplo
   `src/actions/banking/access.ts`. Antes de qualquer consulta financeira,
   uso de chave ou pedido externo, verificar ambiente e sessão assinada do
   proprietário. Exigir a identidade exata do servidor em cada operação.
   Não aceitar `userId`, `actingAs` ou `trigger=scheduled` do cliente. Manter a
   verificação da propriedade da conta mesmo com RLS.
2. Em [Importar](../src/app/%28app%29/import/page.tsx), mostrar ao dono elegível
   uma entrada separada do CSV, marcada **Simulação · dados fictícios**.
   Mostrar instituição, conta mascarada, moeda, período, última consulta
   bem-sucedida e data de validade. Explicar o acesso de leitura e onde os dados
   ficariam. Cancelar deve descartar a simulação. Em A não existe botão de
   gravação financeira. Respeitar traduções, privacidade e vista móvel.
3. Propor um adaptador pequeno com operações de descoberta, início, conclusão,
   consulta de contas, saldos, página de movimentos e revogação. Usar tipos
   distintos para conta interna, referência opaca do banco e consentimento.
   A simulação deve fornecer respostas pelos mesmos métodos do futuro cliente.
   A interface não expõe o token, UID bruto, IBAN completo, JWT ou chave.
4. Isolar o transporte externo em módulo exclusivo do servidor. Colocar
   funções puras de validação, normalização e conciliação em `src/lib/banking/`,
   sem I/O, React ou base de dados. Manter o acesso a dados em `src/actions/`.
   Nos módulos `"use server"`, expor apenas operações assíncronas autorizadas.
   Ler o guia local de Route Handlers do Next instalado antes de criar rotas.
5. Prever estados de carregamento, recusa, cancelamento, nenhuma conta
   elegível, ligação expirada, dados parciais, autenticação necessária e
   indisponibilidade. Indicar a última leitura válida. Uma falha nunca
   substitui o saldo por zero nem apaga um movimento.
6. Verificar os dois caminhos de acesso direto, rota HTTP e Server Action.
   Ocultar o botão apenas melhora a interface. Anónimo, sessão revogada,
   utilizador comum, conta alheia e origem não autorizada não recebem dados
   bancários, nem desencadeiam pedidos ao fornecedor.

### Exemplo fictício para os testes

Conta à ordem em EUR, saldo inicial de 1 000,00 €. O extrato tem dois
débitos de 12,50 € com a mesma descrição e data, referências distintas,
e um crédito contabilizado de 100,00 €. Há ainda uma reserva pendente de
30,00 €. Uma das compras já foi registada manualmente.

- O extrato deve mostrar três movimentos
  contabilizados, 25,00 € de débitos, 100,00 € de créditos, líquido de
  75,00 € e saldo contabilístico de 1 075,00 €. A reserva fica separada.
- Pedir ao dono que associe a compra manual a apenas um dos débitos. Depois
  dessa escolha restam dois movimentos novos. Preservar a categoria e notas
  da compra associada. Em A e B o livro permanece inalterado.
- Em C, se o Money OS já mostrar 1 075,00 €, importar o histórico mantém
  1 075,00 €. Repetir a confirmação ou inverter a ordem das páginas cria
  zero movimentos adicionais.

## 4. Entrega B · consulta sem escrita financeira

Começar pelo [exemplo oficial em Python][eb]. Validar a especificação vigente
do fornecedor antes de implementar cada campo. Os exemplos registam respostas
e usam dados de teste que não devem ser copiados para produção.

| Operação proposta | Contrato e verificação |
|---|---|
| `GET /application` e `GET /aspsps` | Confirmar aplicação e ambiente, país, banco, clientes particulares e capacidades. No modo restrito, confirmar a pré-ligação das contas no painel |
| `POST /auth` | Solicitar só AIS, validade permitida pelo banco, instituição selecionada, origem fixa, `state` imprevisível de uso único e retorno exato. Autenticação na página do banco ou fornecedor |
| `GET /api/banking/callback` no Money OS | Validar estado, prazo, navegador, sessão atual e utilizador antes de consumir o código. Tratar recusa, repetição e sessão expirada |
| `POST /sessions` e `GET /sessions/{id}` | Trocar o código uma única vez no servidor. Obter contas autorizadas e validade efetiva. Não escolher automaticamente a primeira conta |
| `GET /accounts/{uid}/balances` e `GET /accounts/{uid}/transactions` | Consultar apenas a conta escolhida e autorizada. Pedir datas limitadas, seguir `continuation_key` até ao fim. Validar formato, moeda, estado, sinal e tipo de saldo |
| Desligar | Confirmar a operação de revogação na API vigente, incluindo se `DELETE /sessions/{id}` termina também o consentimento. Interromper localmente de imediato e explicar o que falta revogar no banco |

**Proteção do fluxo.** Guardar no servidor apenas o necessário para vincular
a tentativa ao dono, navegador, banco, origem e ambiente, com prazo curto e
consumo atómico. Rejeitar estado ausente, trocado, repetido ou expirado.
Usar cookie de vinculação `HttpOnly` com política compatível com o regresso do
banco e `Secure` em HTTPS. Confirmar a sessão também depois da autorização.
Proteger operações iniciadas pelo browser contra CSRF. Uma recusa não altera
a ligação anterior.

O [proxy](../src/proxy.ts) pode enviar pedidos anónimos para `/login?next=…`
com a query original. Impedir que `code` e `state` passem para esse parâmetro.
Tratar exclusivamente o caminho de retorno, com validação própria e sem
tornar público o prefixo bancário. Responder com `303` para um caminho local
limpo, `Cache-Control: no-store` e `Referrer-Policy: no-referrer`. Suprimir
queries sensíveis também no servidor HTTP, proxy e registos de erros. Não
testar com uma conta real se qualquer camada imprimir o código.

**Transporte.** Utilizar o cliente e a biblioteca de assinatura compatíveis
com a especificação atual. Restringir o destino de chamadas autenticadas à
origem HTTPS documentada e aos métodos AIS necessários. Nunca encaminhar
autorização em redirecionamentos. Validar o URL de autorização do navegador
segundo as regras do fornecedor. Usar metadados verdadeiros quando exigidos.
Não simular presença do cliente, IP ou agente de utilizador. Definir limites
de tempo, bytes, páginas e linhas. Um cursor repetido, página em falta ou
resposta inválida marca a consulta como incompleta e impede confirmação.
Respeitar `Retry-After` e não repetir automaticamente uma troca de código de
resultado incerto.

**Sessão transitória.** Na primeira consulta usar um processo local único
e um armazenamento temporário privado com expiração, isolado por tentativa,
sem guardar respostas completas. Descartar credenciais ao cancelar ou
terminar. Se o processo cair, informar como revogar no fornecedor. Não
confundir apagar a referência local com revogar o acesso externo.
Para operações recorrentes, exigir o desenho persistente da entrega D.

## 5. Entrega C · conciliar antes de gravar

- Aceitar inicialmente uma conta existente, ativa, `accountType=bank`,
  `balanceMeaning=cash_only` e EUR, sem outra sincronização. Validar esta
  condição novamente ao gravar. Rejeitar conta mista, posição, carteira
  de títulos ou moeda diferente. Não converter automaticamente.
- Mostrar data inicial inclusiva e período efetivamente obtido. Permitir
  rever a fronteira com o último CSV. Distinguir data de contabilização e
  data-valor. Preservar o dia civil fornecido e testar a mudança de hora.
  Converter o montante decimal para cêntimos exatos usando as regras do
  projeto. Não inferir o sinal pela descrição. Separar pendentes dos
  contabilizados e pôr os estados desconhecidos em revisão.
- Distinguir saldo contabilístico, disponível e respetivos instantes.
  Importar movimentos nunca incrementa automaticamente `accounts.balance`.
  Quando o saldo do banco for comparável, mostrar diferença e oferecer
  atualização explícita pelo fluxo normal de acerto, com proteção contra
  alterações concorrentes. Um saldo negativo pode ser legítimo.
- Preservar as regras de [património](../src/lib/accounting/networth.ts),
  [dinheiro livre](../src/lib/accounting/unallocated.ts) e
  [transferências](../src/actions/transactions.ts). Uma transferência entre
  contas próprias não é receita mais despesa. Propor associação a pernas já
  registadas e exigir confirmação. Enquanto a correspondência for ambígua,
  não lançar nem criar a outra perna. Aplicar a mesma cautela a subscrições,
  reembolsos, estornos e cobranças já confirmadas.

### Identidade e repetição segura

Os testes públicos do Sure documentam [IDs partilhados][same],
[IDs rotativos][rotate], [IDs ausentes][missing] e [páginas sobrepostas][refs].
São casos a reproduzir com dados sintéticos. Não assumir que acontecem em
todos os bancos.

1. Definir a identidade da origem por utilizador, fornecedor, instituição e
   conta interna ligada. Revalidar a conta se o UID mudar na reconexão.
   Guardar referências minimizadas, distinguindo o ID do movimento e a
   referência de lançamento. Não usar apenas `transaction_id` como chave única.
2. Para uma referência que o banco garanta ser estável e única, usar uma
   restrição na base dentro desse âmbito. Se a mesma referência mudar de
   valor, moeda ou natureza, sinalizar conflito. Na ausência de garantia,
   comparar conjuntos e multiplicidades, incluindo histórico manual e CSV.
   Data, montante e descrição sugerem candidatos. Não eliminam linhas.
3. Classificar cada linha como nova, já importada, provável correspondência,
   pendente ou a rever. Uma linha existente só pode ser associada a uma
   entrada de cada vez. Preservar categorias, etiquetas e notas. Não apagar
   dados locais porque desapareceram de uma janela de consulta.
4. Confirmar uma pré-visualização válida no servidor por ID opaco, versão,
   prazo e seleção. Revalidar propriedade, consentimento e versão da conta.
   Não aceitar montantes, conta bancária ou identidade arbitrários do browser.
   Recalcular conflitos sob bloqueio da conta e transação PostgreSQL. Gravar
   linhas, associações, recibo da operação e ponto de continuação em conjunto.
   A mesma intenção devolve o recibo anterior. Um pedido alterado com o mesmo
   ID é recusado. Não manter uma transação aberta enquanto se chama o banco.
5. Guardar os movimentos novos com `source=bank`. Usar `externalId` apenas
   para uma referência apropriada à exportação, nunca uma credencial ou IBAN.
   Manter uma fronteira inicial fixa e, em separado, a última janela concluída.
   Reconsultar com sobreposição para movimentos tardios. Uma falha ou recusa
   não avança a janela. A anulação deve respeitar edições posteriores e impedir
   a recriação silenciosa numa repetição.

## 6. Persistência, restauro e operação

Preferir uma ligação bancária separada de `account_connections`. Para C,
avaliar uma tabela de associações de movimentos e recibos. Para D, separar
consentimento, contas autorizadas e estado de sincronização. Um consentimento
pode abranger várias contas. Desligar uma conta não deve cortar outras sem
aviso. Descrever chaves estrangeiras, relações e ciclo de vida antes de migrar.

- Em cada tabela privada usar `ownedBy()`, RLS com política `own_rows`,
  restrições por utilizador e validação dos dois extremos de cada associação.
  Seguir [CLAUDE.md](../CLAUDE.md) para Drizzle. Gerar migrações com
  `npm run db:generate`, confirmar o diário, aplicar apenas na base isolada e
  repetir a geração até obter `No schema changes`. Não escrever SQL solto.
- Em D usar armazenamento de segredos do sistema operativo no PC ou solução
  local equivalente com proteção em repouso. A base financeira recebe apenas
  uma referência opaca não utilizável como credencial. Documentar como rodar
  a chave, recuperar de perda e desligar. Nenhum segredo em browser, bundle,
  mensagens, Git, telemetria, Vercel ou backup pessoal.
- Distinguir o JSON individual do backup integral do serviço. Exportar
  histórico e associações portáteis sem capacidades de acesso. Não confiar
  em permissões ou sessões restauradas. Testar backups antigos, referências
  cruzadas, restauro em segunda instalação e reconciliação após nova ligação.
  Invalidar tentativas antigas e não reativar sincronização após restauro.
- Ao apagar ou substituir a conta, cancelar trabalhos em curso, impedir
  gravações tardias e prever revogação. Se o pedido remoto falhar, mostrar
  instruções de revogação e estado pendente. Separar desligar a ligação de
  apagar histórico financeiro. Rever também a limpeza de contas vazias.
- Agendar em D apenas no PC com chave e consentimento ativo. Não aproveitar
  automaticamente o ciclo de 15 minutos. Começar sem agendamento e só ligar
  após apurar limites por fornecedor e banco. Guardar orçamento de chamadas
  entre reinícios, impedir execuções concorrentes e suspender perante expiração,
  nova autenticação ou revogação. Nunca apresentar a última leitura como atual
  depois de falhar. Leituras automáticas não aprovam lançamentos duvidosos.

## 7. Critérios de aceitação para o Claude Code

Testar os cenários da entrega implementada e conservar os anteriores.
Usar dados inventados em testes e capturas. Nunca tocar na base partilhada
para validar a integração.

| Entrega | Cenário | Resultado exigido |
|---|---|---|
| A | Configuração ausente, inválida, Vercel, anónimo, sessão revogada ou segunda pessoa | Sem acesso bancário por interface, URL, ação direta ou alteração do corpo do pedido. Zero chamadas ao fornecedor |
| A | Dono no PC, `owner` e `fixture`, edições `money` e `full`, com e sem `OWNER_FULL_EDITION` | Apenas o dono vê a simulação. CSV e permissões de investimento inalterados. Nenhuma escrita financeira |
| A | Exemplo de 1 075 €, duas compras iguais, reserva, saldo negativo ou ausente, moeda diferente | Multiplicidade e sinais corretos. Ambiguidades visíveis. Ausência nunca vira zero |
| B | Recusa, regresso sem sessão, estado errado, expirado ou repetido, outra pessoa, duas abas | Nenhuma sessão atribuída à pessoa errada. Uma única troca por tentativa. Nenhum código em logs ou em `next` |
| B | Zero contas, múltiplas contas, página repetida, timeout, 429, sessão expirada, revogação indisponível | Mensagens acionáveis, limites respeitados e sem gravação parcial |
| C | Páginas em ordem inversa, histórico CSV, IDs repetidos ou trocados, pendente que passa a contabilizado | Sem duplicação ou perda de linhas. Conflitos por resolver ficam por gravar |
| C | Dois pedidos simultâneos, confirmação repetida, falha a meio, restauro e anulação | Um efeito, recibos coerentes, rollback integral em falha e saldo reconciliado uma vez |
| C/D | PostgreSQL, duas pessoas, conta apagada, exportação e restauro | RLS efetiva, nenhuma credencial exportada e nenhuma sessão reativada |
| D | Reinício, quotas esgotadas, ligação revogada durante leitura, PC desligado | Sem acesso fora da janela nem gravação tardia. Última leitura identificada |

Na raiz da cópia de desenvolvimento isolada, executar os seguintes comandos.

```sh
npx tsc --noEmit
npm test -- --maxWorkers=2
npm run lint
npm run build
```

Incluir testes de acessos diretos, `money-edition`, `row-security`,
`import-ownership-postgres`, `money-flows-postgres`, `connection-output-security`
e backups. Validar em navegador a 390 e 1280 px em português e inglês,
em ambas as edições. Verificar também o CSV com o modo desligado.
Não compilar sobre uma instalação em serviço. Comparar o esquema numa cópia
isolada e executar `npm run audit` apenas contra a base de testes preparada.
Registar comandos, contagens, falhas, testes omitidos e o que foi demonstrado
só com simulação. Atualizar apenas [F38](../TAREFAS.md) para o estado da tarefa.

**Reversão.** Desligar o modo, parar o agendador e invalidar tentativas e
sessões. Confirmar no fornecedor a revogação, testar que a ligação fica
inacessível e que o CSV e o histórico continuam disponíveis. Nunca executar
um restauro global como forma de anular uma importação.

## 8. Se houver decisão de abrir ao público

Exigir primeiro a [avaliação comercial e regulamentar](OPEN_BANKING.md).
Criar uma autorização bancária por pessoa e país, independente da edição
de investimentos. Manter o modo público desligado por omissão e ativar por
grupos após aprovação. Não promover a chave privada do piloto para uma API
partilhada. Separar aplicações, chaves e sessões por ambiente. Reavaliar
custódia de segredos, hospedagem, papéis, auditoria, quotas, consentimentos,
portabilidade, eliminação, gestão de incidentes e revisão de segurança externa.

Antes da exposição real, alinhar os textos em
[documentos legais](../src/lib/legal/documents.ts), manual e ecrã Importar,
traduzir pelo fluxo de [i18n](I18N.md), rever as declarações da Google Play e
seguir a [checklist legal](LEGAL_SECURITY_CHECKLIST.md). Testar a passagem
pelo navegador do sistema e o regresso no Android sem recolher credenciais
no WebView. A aplicação [mobile](../mobile/README.md) tem armazenamento e
regras próprios. A implementação web não comprova funcionamento nativo.

[eb]: https://github.com/enablebanking/enablebanking-api-samples/blob/7a16788840c42b63c305652f8ea29ab69207db25/python_example/account_information.py
[same]: https://github.com/we-promise/sure/blob/2df72363ab0cead428b95bc2ce1dca17e23908cf/test/models/enable_banking_item/importer_shared_transaction_id_test.rb
[rotate]: https://github.com/we-promise/sure/blob/2df72363ab0cead428b95bc2ce1dca17e23908cf/test/models/enable_banking_item/importer_rotating_ids_test.rb
[missing]: https://github.com/we-promise/sure/blob/2df72363ab0cead428b95bc2ce1dca17e23908cf/test/models/enable_banking_item/importer_id_less_test.rb
[refs]: https://github.com/we-promise/sure/blob/2df72363ab0cead428b95bc2ce1dca17e23908cf/test/models/enable_banking_item/importer_booked_references_test.rb
