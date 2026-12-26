/**
 * The privacy notice, the terms and how to delete an account: the three pages
 * an app store asks for, and the ones a person signing up is entitled to read
 * first.
 *
 * Every sentence here is a claim about how the app behaves, so it is written
 * from the code, not from what such pages usually say. When the app changes —
 * a new provider, a new field, a new place data goes — this file changes with
 * it, and `LEGAL_UPDATED` moves. `docs/LEGAL_SECURITY_CHECKLIST.md` lists what
 * must never be claimed; the tests check the worst of it.
 *
 * Pure: who runs the site arrives as an argument (`operatorFrom` reads it from
 * the environment), so the same text is testable without a server.
 */
import { localeOf, type Language } from "@/lib/i18n/languages";
import { messagesFor } from "@/lib/i18n/messages";
import { interpolate } from "@/lib/i18n/catalogs";
import { legalCatalogs } from "./catalogs";
import { legalTemplate } from "./translation";
import type { LegalKind } from "./paths";
import { INVESTMENTS_ENABLED, type ProductEdition } from "@/lib/release/edition";

export { LEGAL_KINDS, LEGAL_PATHS, type LegalKind } from "./paths";

const BUILD_EDITION: ProductEdition = INVESTMENTS_ENABLED ? "full" : "money";

/** The day the text last changed in substance. */
export const LEGAL_UPDATED = "2026-12-26";

/** Who runs this copy of Money OS, and how to reach them. Either may be unset. */
export interface Operator {
  name: string | null;
  email: string | null;
}

export interface LegalSection {
  heading: string;
  /** `**bold**` as in Rich; addresses and https links are made clickable by the page. */
  paragraphs: string[];
}

export interface LegalDocument {
  title: string;
  intro: string;
  updatedLabel: string;
  sections: LegalSection[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * `OPERATOR_NAME` and `CONTACT_EMAIL`, trimmed. An email that is not one is
 * treated as unset rather than printed: a privacy page must not tell people to
 * write to something that cannot receive.
 */
export function operatorFrom(env: { [name: string]: string | undefined }): Operator {
  const name = env.OPERATOR_NAME?.trim() || null;
  const email = env.CONTACT_EMAIL?.trim() || null;
  return { name, email: email && EMAIL.test(email) ? email : null };
}

function baseLegalDocument(kind: LegalKind, language: Language, operator: Operator): LegalDocument {
  if (language === "pt") return pt(operator)[kind];
  if (language === "en") return en(operator)[kind];
  // Translate fixed templates before inserting identity, never user content.
  const template = en({ name: operator.name ? "{operatorName}" : null, email: operator.email ? "{operatorEmail}" : null })[kind];
  const m = messagesFor(language);
  const values = {
    operatorName: operator.name ?? "", operatorEmail: operator.email ?? "",
    settings: m.nav.settings, account: m.settings.accountTitle,
    deleteAccount: m.account.deleteStart, forgot: m.auth.forgot,
    yourData: m.labels["Your data"],
  };
  const translate = (text: string) => {
    const key = legalTemplate(text);
    const translated = legalCatalogs[language][key];
    if (!translated) throw new Error(`Missing legal translation: ${language}: ${key}`);
    return interpolate(translated, values);
  };
  return {
    title: translate(template.title), intro: translate(template.intro), updatedLabel: translate(template.updatedLabel),
    sections: template.sections.map(section => ({ heading: translate(section.heading), paragraphs: section.paragraphs.map(translate) })),
  };
}

export function legalDocument(kind: LegalKind, language: Language, operator: Operator, edition: ProductEdition = BUILD_EDITION): LegalDocument {
  const document = baseLegalDocument(kind, language, operator);
  // The launch supports en/pt. Other full-edition languages retain their existing
  // translations and show this new provider disclosure in English until reviewed.
  const portuguese = language === "pt";
  const paragraphs = kind === "privacy" ? [portuguese
    ? "Quando a entrada com Google está ativa e a escolhes, a Money OS guarda o identificador estável da tua conta Google e o email fornecido. Google trata a autenticação e os seus dados técnicos; não lhe enviamos registos financeiros nem pedimos acesso a Gmail, Drive ou contactos. Os tokens Google não são conservados para uso futuro. Cookies de segurança associam a tentativa ao navegador durante até cinco minutos; uma confirmação verificada para uma operação sensível dura até um minuto."
    : "Where Google sign-in is enabled and you choose it, Money OS keeps your stable Google account identifier and the email provided. Google handles authentication and its technical data; we do not send it financial records or request Gmail, Drive or contacts access. Google tokens are not retained for future use. Security cookies bind a request to its browser for up to five minutes; a verified confirmation for a sensitive operation lasts up to one minute."]
    : kind === "terms" ? [portuguese
      ? "Se associares Google, também podes entrar por esse método. As indicações sobre perder a palavra-passe e o código de recuperação referem-se a contas sem outro método disponível. Uma conta só Google recebe um código de recuperação: usá-lo define uma palavra-passe Money OS, renova o código, termina sessões antigas e suspende a associação Google até a associares novamente. Desassociar Google exige uma palavra-passe Money OS funcional. Contas com emails iguais não são juntas automaticamente."
      : "If you link Google, you can also sign in that way. The guidance about losing both your password and recovery code applies to accounts without another available method. A Google-only account receives a recovery code: using it sets a Money OS password, rotates the code, ends older sessions and suspends the Google link until you link it again. Disconnecting Google requires a working Money OS password. Accounts with matching emails are never joined automatically."]
      : [portuguese
        ? "Se a tua conta só usa Google, confirma Google para a eliminação e escreve o email da conta, em vez de uma palavra-passe Money OS. Apagar a conta também apaga a associação Google; não apaga a tua conta Google. Se perderes acesso ao Google, usa o código de recuperação em Esqueceste a palavra-passe? para definir uma palavra-passe Money OS. Continua disponível o pedido de eliminação pelo contacto indicado nesta página."
        : "If your account uses only Google, confirm Google for deletion and type your account email instead of a Money OS password. Deleting the account also deletes its Google link; it does not delete your Google Account. If you lose Google access, use your recovery code through Forgot your password? to set a Money OS password. The deletion request through the contact on this page remains available."];
  const sections = [...document.sections, { heading: portuguese ? "Entrada com Google, quando disponível" : "Google sign-in, when available", paragraphs }];
  if (kind === "privacy") {
    // Beside the Android widgets: the other thing the phone keeps on its own.
    // Like the Google text, languages beyond en/pt read it in English until reviewed.
    const kept = sections[1];
    const at = kept.paragraphs.length - 4;
    sections[1] = { ...kept, paragraphs: [...kept.paragraphs.slice(0, at), portuguese ? APP_LOCK_PT : APP_LOCK_EN, ...kept.paragraphs.slice(at)] };
  }
  if (kind === "privacy") sections.push({
    heading: portuguese ? "Proteção de pedidos e cópias" : "Protecting requests and backups",
    paragraphs: [portuguese
      ? "Para limitar importações, exportações, restauros, relatórios PDF, widgets, alertas, atualizações de câmbios, registos de transferências e juros, pesquisa de ativos e sincronizações repetidos, o servidor guarda contadores de pedidos e impressões digitais irreversíveis da pessoa e da ligação, sem o endereço IP em claro. Os contadores usam uma janela máxima de um dia; registos inativos com mais de um dia são removidos ao admitir novos pedidos. As reservas de trabalho expiram em seis minutos. O histórico da tua conta conserva recibos com o identificador e a impressão digital da operação, para uma repetição de rede não duplicar movimentos nem substituir novamente os dados."
      : "To limit repeated imports, exports, restores, PDF reports, widgets, alerts, exchange-rate updates, transfer and interest records, asset searches and syncs, the server stores request counters and one-way fingerprints of the person and connection, without a plain IP address. Counters use windows of at most one day; inactive records older than a day are removed when new requests are admitted. Work reservations expire after six minutes. Your account history retains receipts with the operation identifier and fingerprint so a network retry does not duplicate movements or replace your data again.",
      portuguese
      ? "Para evitar repetir cálculos, os widgets e alertas podem reutilizar resultados durante 15 segundos. Estes resultados ficam temporariamente na mesma base de dados, separados por pessoa e acessíveis apenas à respetiva conta. São substituídos quando renovados e apagados ao restaurar os dados ou eliminar a conta; não fazem parte da cópia financeira individual. O navegador e serviços intermédios não recebem autorização para guardar estas respostas em cache."
      : "To avoid repeated calculations, widgets and alerts may reuse results for 15 seconds. These results are stored temporarily in the same database, separated by person and accessible only to that account. They are replaced on refresh and removed on financial restore or account deletion; they are excluded from the individual financial backup. Browsers and intermediary services are not instructed to cache these responses."],
  });
  // Languages beyond en/pt read this in English until reviewed, like the Google text.
  if (kind === "privacy") sections.push({ heading: portuguese ? "Ligação a bancos" : "Bank connections", paragraphs: portuguese ? BANKS_PT : BANKS_EN });
  const result = { ...document, sections };
  return edition === "money" && (language === "en" || language === "pt") ? moneyEdition(kind, language, result) : result;
}

const BANKS_EN = [
  "**Only the account of the person who runs the site can connect a bank.** No other account has this option, and nothing here applies to yours.",
  "The connection goes through Enable Banking Oy, a company in Finland that is authorised to read bank accounts with their holder's permission. The person signs in on the bank's own page: Money OS never receives the bank password or codes. Access is for reading only, never for payments, and lasts at most 90 days at a time.",
  "What arrives is the accounts covered, their balances and up to 90 days of movements. The movements saved, the bank's name, the last four characters of the account number, the balance and one-way fingerprints used to recognise repeats are kept in the database. The permission itself, with the bank's identifiers for the accounts, is kept there encrypted, with a key that is not in the database. While a bank is being connected, what it answered is also kept encrypted and stops being usable after 15 minutes; if the connection was left halfway, it is erased the next time Money OS is opened after that. None of these encrypted records is in the personal backup.",
  "Disconnecting asks Enable Banking to end the permission and erases it here. Movements already saved stay until they are deleted.",
];
const BANKS_PT = [
  "**Só a conta da pessoa que gere o site pode ligar um banco.** Nenhuma outra conta tem esta opção, e nada disto se aplica à tua.",
  "A ligação passa pela Enable Banking Oy, uma empresa da Finlândia autorizada a ler contas bancárias com a permissão do titular. A pessoa entra na página do próprio banco: a Money OS nunca recebe a palavra-passe nem os códigos do banco. O acesso é só de leitura, nunca para pagamentos, e dura no máximo 90 dias de cada vez.",
  "O que chega são as contas abrangidas, os saldos e até 90 dias de movimentos. Ficam na base de dados os movimentos guardados, o nome do banco, os últimos quatro caracteres do número da conta, o saldo e impressões digitais irreversíveis que servem para reconhecer repetições. A própria permissão, com os identificadores que o banco dá às contas, fica lá cifrada, com uma chave que não está na base de dados. Enquanto um banco está a ser ligado, o que ele respondeu também fica cifrado e deixa de poder ser usado ao fim de 15 minutos; se a ligação ficou a meio, é apagado na vez seguinte em que a Money OS for aberta depois disso. Nenhum destes registos cifrados vai na cópia de segurança pessoal.",
  "Desligar pede à Enable Banking que termine a permissão e apaga-a aqui. Os movimentos já guardados ficam até serem apagados.",
];
const APP_LOCK_EN = "**App lock on Android:** if you turn it on, the app asks for the phone's own screen lock — its PIN, pattern, password or fingerprint — before showing anything, and keeps its content out of screenshots and the recent-apps screen. Android does the check: Money OS never receives your fingerprint, face or PIN. Whether the lock is on is kept only on that phone.";
const APP_LOCK_PT = "**Bloqueio da app no Android:** se o ligares, a app pede o bloqueio de ecrã do próprio telemóvel — o PIN, padrão, palavra-passe ou impressão digital — antes de mostrar o que quer que seja, e tira o conteúdo das capturas de ecrã e do ecrã de apps recentes. É o Android que faz a verificação: a Money OS nunca recebe a tua impressão digital, rosto ou PIN. Se o bloqueio está ligado fica guardado só nesse telemóvel.";

/**
 * The money edition has no investments, wallets, broker connections or Library,
 * so its pages must not describe them. Exact replacements: a sentence that no
 * longer matches the full text fails loudly instead of being published stale.
 * Only en/pt: the edition offers no other language.
 */
const MONEY_EDITION: Record<"en" | "pt", Record<LegalKind, [string, string | null][]>> = {
  en: {
    privacy: [
      ["**What you put in:** the accounts, balances, movements, categories, budgets, investments, notes", "**What you put in:** the accounts, balances, movements, categories, budgets, goals, bills, notes"],
      ["**Wallet addresses** you add to follow a public blockchain account, such as a Hyperliquid address.", null],
      ["**Broker API keys are not accepted on the published site.** Connections that need a key only work on a copy of Money OS that you run on your own computer.", null],
      ["To show prices, exchange rates and logos, the server asks market-data services such as Yahoo Finance, Stooq and Frankfurter, Parqet's logo service and coins' own websites about the symbols and currencies involved. They are not told who is asking.",
        "To convert between currencies, the server asks Frankfurter, a public exchange-rate service, for the rates of the currencies involved. It is not told who is asking."],
      ["In the Library, your browser plays videos from YouTube in its privacy-enhanced mode; YouTube sees your IP address and which video was asked for. Links to brokers and other sites open them under their own terms and privacy policies.",
        "Links to other sites open them under their own terms and privacy policies."],
      ["(a backup file, and CSV for movements and holdings)", "(a backup file, and CSV for movements)"],
    ],
    terms: [
      ["accounts, spending, budgets and investments.", "accounts, spending, budgets and savings goals."],
      ["Prices, exchange rates and anything imported come from other sources and may be late, incomplete or wrong. A price or rate the app does not have is shown as unknown, not as zero. Check with your bank or broker before",
        "Exchange rates and anything imported come from other sources and may be late, incomplete or wrong. A rate the app does not have is shown as unknown, not as zero. Check with your bank before"],
    ],
    deletion: [["budget, investment, connection, note and setting", "budget, goal, note and setting"]],
  },
  pt: {
    privacy: [
      ["**O que registas:** as contas, saldos, movimentos, categorias, orçamentos, investimentos, notas", "**O que registas:** as contas, saldos, movimentos, categorias, orçamentos, objetivos, pagamentos agendados, notas"],
      ["**Endereços de carteiras** que acrescentas para acompanhar uma conta pública numa blockchain, como um endereço Hyperliquid.", null],
      ["**O site publicado não aceita chaves de API de corretoras.** As ligações que precisam de chave só funcionam numa cópia da Money OS a correr no teu próprio computador.", null],
      ["Para mostrar preços, câmbios e logótipos, o servidor pergunta a serviços de dados de mercado, como o Yahoo Finance, o Stooq e o Frankfurter, ao serviço de logótipos da Parqet e aos sites das próprias criptomoedas pelos símbolos e moedas em causa. Não lhes é dito quem pergunta.",
        "Para converter entre moedas, o servidor pergunta ao Frankfurter, um serviço público de câmbios, as taxas das moedas em causa. Não lhe é dito quem pergunta."],
      ["Na Biblioteca, o teu navegador reproduz vídeos do YouTube no modo de privacidade melhorada; o YouTube vê o teu endereço IP e o vídeo pedido. As ligações para corretoras e outros sites abrem-nos com os termos e políticas de privacidade deles.",
        "As ligações para outros sites abrem-nos com os termos e políticas de privacidade deles."],
      ["(um ficheiro de backup, e CSV para movimentos e posições)", "(um ficheiro de backup, e CSV para movimentos)"],
    ],
    terms: [
      ["contas, gastos, orçamentos e investimentos.", "contas, gastos, orçamentos e objetivos de poupança."],
      ["Preços, câmbios e o que é importado vêm de outras fontes e podem estar atrasados, incompletos ou errados. Um preço ou câmbio que a app não tem aparece como desconhecido, não como zero. Confirma com o teu banco ou corretora antes",
        "Câmbios e o que é importado vêm de outras fontes e podem estar atrasados, incompletos ou errados. Um câmbio que a app não tem aparece como desconhecido, não como zero. Confirma com o teu banco antes"],
    ],
    deletion: [["orçamentos, investimentos, ligações, notas e definições", "orçamentos, objetivos, notas e definições"]],
  },
};

function moneyEdition(kind: LegalKind, language: "en" | "pt", document: LegalDocument): LegalDocument {
  let sections = document.sections;
  for (const [from, to] of MONEY_EDITION[language][kind]) {
    let found = false;
    sections = sections.map(section => ({
      ...section,
      paragraphs: section.paragraphs.flatMap(paragraph => {
        if (!paragraph.includes(from)) return [paragraph];
        found = true;
        return to === null ? [] : [paragraph.replace(from, () => to)];
      }),
    }));
    if (!found) throw new Error(`Money edition legal text is stale: ${language}: ${from.slice(0, 60)}`);
  }
  return { ...document, sections };
}

/** "6 October 2026" / "6 de outubro de 2026". */
export function updatedOn(language: Language): string {
  const [y, m, d] = LEGAL_UPDATED.split("-").map(Number);
  if (language !== "en" && language !== "pt") {
    return new Intl.DateTimeFormat(localeOf(language), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
  }
  const months =
    language === "pt"
      ? ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"]
      : ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  return language === "pt" ? `${d} de ${months[m - 1]} de ${y}` : `${d} ${months[m - 1]} ${y}`;
}

const CNPD = "https://www.cnpd.pt";

function en(op: Operator): Record<LegalKind, LegalDocument> {
  const who = op.name ? `${op.name}, a private individual in Portugal` : "a private individual in Portugal";
  const write = op.email
    ? `write to ${op.email}`
    : "write to the contact address on Money OS's Google Play page";
  return {
    privacy: {
      title: "Privacy notice",
      intro:
        "What Money OS keeps about you, why, who else handles it, and how to get it back or have it erased. Written for this app as it works today, in plain words.",
      updatedLabel: "Last updated",
      sections: [
        {
          heading: "Who is responsible",
          paragraphs: [
            `Money OS is run by ${who}, who decides how your data is used (the "controller" under the GDPR). For anything on this page, ${write}.`,
          ],
        },
        {
          heading: "What is kept",
          paragraphs: [
            "**Your account:** your email address; a scrambled form (a hash) of a key your device derives from your password — the password itself never leaves your device; a hash of your recovery code; when the account was made; and how many wrong passwords were typed lately, to stop guessing.",
            "**What you put in:** the accounts, balances, movements, categories, budgets, investments, notes and other records you type in or import, and the name and a fingerprint (hash) of each file you import, so the same statement is not imported twice. The rows read from an imported file are kept; the file itself is not.",
            "**Wallet addresses** you add to follow a public blockchain account, such as a Hyperliquid address.",
            "**Broker API keys are not accepted on the published site.** Connections that need a key only work on a copy of Money OS that you run on your own computer.",
            "**In your browser or the app:** a sign-in cookie (it lasts until the account goes 30 days unused), a cookie with your language, and display preferences such as the theme, which panels are open, and dismissal of the getting-started checklist for this account on this device, kept in the browser's own storage.",
            "**If you open the examples:** a necessary cookie remembers that you are looking at them and ends when you leave them or close the browser. The people, accounts and amounts shown are invented, no account is created, and nothing you type there is kept.",
            "If you choose QR sign-in, a necessary cookie binds the request to your browser for five minutes. The server temporarily stores hashed request codes, the expiry, attempt count and, after approval, the approving account and session time. Successful use or cancellation deletes the request; expired requests are removed when another QR request is created. Scanning alone does not sign anyone in: approval from a signed-in device is required.",
            "**Android widgets:** the last financial figures read, with the names of upcoming bills and subscriptions and the titles of alerts, are kept on the phone, with their reading time, to display while offline. Hiding amounts in the widgets changes what they show, not what is kept. That copy is removed when a refresh finds the session is no longer accepted or no site is configured. Financial alert notifications are also removed when their refresh finds this; simply losing the connection does not erase them.",
            "**Technical records:** like every website, the hosting provider records requests — IP address, time, page asked for — and keeps them for a short time to run and protect the service.",
            "**Attempts to sign in:** to stop one connection from guessing passwords or making accounts in bulk, the service counts sign-in, sign-up and recovery attempts per connection. It keeps a one-way fingerprint of the connection's address — not the address itself — with the time, and deletes it after a day.",
            "**Automated registration protection:** on the site hosted by Vercel, BotID uses technical browser and request signals and may use necessary security cookies to check new-account requests. Money OS does not add registration fields or financial records to its BotID verification call.",
            "**Server failure events:** Money OS also writes the time, a generic error category, the HTTP method and the kind of operation to the hosting logs. These additional events exclude request contents, addresses, account identifiers, financial values, passwords and error messages. No additional reporting provider receives them. The kind of page that failed and the time are also kept in the database for 30 days, so that the person who runs the site can see that something failed.",
            "**Help and feedback:** what you write to us from the app, its subject and the time are kept with your account, together with the app version and the phone model unless you untick that option. The person who runs the site reads it to solve the problem and can reply to your account's email. The app never adds balances or movements. It is erased when you delete your account.",
          ],
        },
        {
          heading: "What is not done with it",
          paragraphs: [
            "No advertising, no audience analytics, no selling or sharing for marketing, no advertising profiles, and no use of your records to train AI. Money OS does not move money and does not give investment advice.",
          ],
        },
        {
          heading: "Why, and on what basis",
          paragraphs: [
            "To give you the service you signed up for — keeping and showing your records — which is the performance of our agreement (GDPR article 6(1)(b)).",
            "To keep the service secure and working — the technical records and the limits on wrong passwords — which is a legitimate interest (article 6(1)(f)).",
          ],
        },
        {
          heading: "Who else handles it",
          paragraphs: [
            "**Vercel** runs the website. **Neon** runs the database, on Amazon Web Services servers in Frankfurt, Germany, where the data is stored encrypted. Both act on our instructions only. Vercel is a US company, so some processing can involve the United States, under the safeguards the GDPR requires for such transfers (the EU–US Data Privacy Framework and the European Commission's standard contractual clauses).",
            "To show prices, exchange rates and logos, the server asks market-data services such as Yahoo Finance, Stooq and Frankfurter, Parqet's logo service and coins' own websites about the symbols and currencies involved. They are not told who is asking.",
            "In the Library, your browser plays videos from YouTube in its privacy-enhanced mode; YouTube sees your IP address and which video was asked for. Links to brokers and other sites open them under their own terms and privacy policies.",
          ],
        },
        {
          heading: "Who can see your records",
          paragraphs: [
            "No other user. The database itself keeps each person's rows apart, so another account cannot read yours even by mistake in the app's code.",
            "The person who runs the site administers the database and so has technical access to it. That access is used only to keep the service running, to fix a problem you report, or where the law requires it. Your records are not end-to-end encrypted, and no system is perfectly secure.",
          ],
        },
        {
          heading: "How long it is kept",
          paragraphs: [
            "For as long as your account exists. Deleting the account erases everything in it at once. The database provider keeps a short rolling history so it can recover from failures, and copies there disappear as that history moves on, within days. Hosting records expire on their own in the same way.",
          ],
        },
        {
          heading: "Your rights",
          paragraphs: [
            "You can see and correct everything in the app itself. **Settings → Your data** gives you a full copy (a backup file, and CSV for movements and holdings). **Settings → Your account → Delete my account** erases the account and everything in it; how to do that without the app is on the page on deleting your account.",
            `You may also ask for access, correction, erasure, restriction or a copy of your data, or object to its use: ${write}. You will get an answer within one month. You can complain to the Portuguese data protection authority, the CNPD (${CNPD}), or the one where you live.`,
          ],
        },
        {
          heading: "Age",
          paragraphs: ["Money OS is for adults. Do not make an account if you are under 18."],
        },
        {
          heading: "Changes",
          paragraphs: [
            "When this notice changes, the date at the top changes with it. A change that affects what is kept or who handles it is announced in the app before it takes effect.",
          ],
        },
      ],
    },
    terms: {
      title: "Terms of use",
      intro: "The agreement between you and whoever runs this site, when you make a Money OS account.",
      updatedLabel: "Last updated",
      sections: [
        {
          heading: "What Money OS is",
          paragraphs: [
            `Money OS is a tool for recording and organising money you already have: accounts, spending, budgets and investments. It is provided by ${who}.`,
            "**It is read-only.** It cannot buy, sell, transfer or withdraw money. It is not a bank, a broker, a custodian or an investment adviser, and nothing in it is a recommendation to buy, sell or hold anything.",
          ],
        },
        {
          heading: "The figures",
          paragraphs: [
            "Prices, exchange rates and anything imported come from other sources and may be late, incomplete or wrong. A price or rate the app does not have is shown as unknown, not as zero. Check with your bank or broker before deciding anything on the strength of a figure here.",
          ],
        },
        {
          heading: "Your account",
          paragraphs: [
            "One account per person, with an email address you can use. Keep your password and your recovery code safe: nobody, including whoever runs this site, can tell you either of them, and an account whose password and recovery code are both lost cannot be opened again.",
            "You are responsible for what you record. Do not use Money OS to break the law, to reach anyone else's data, to overload or attack the service, or to make accounts automatically.",
          ],
        },
        {
          heading: "Free, and still being tested",
          paragraphs: [
            "Money OS is free. It is being tested and will change: features may be added, changed or removed, and the service may pause or end. Before it ends, you will be told in the app with time to download your data.",
          ],
        },
        {
          heading: "Responsibility",
          paragraphs: [
            "The service is provided as it is, with care but without a promise that it is always available or free of errors. As far as the law allows, whoever runs it is not liable for losses from decisions made using it. Nothing here limits a responsibility the law does not allow to be limited, or your rights as a consumer.",
          ],
        },
        {
          heading: "Ending",
          paragraphs: [
            "You can delete your account at any time, which erases everything in it. An account used against these terms may be closed; except where that would be unsafe or unlawful, you will be told why and given the chance to download your data first.",
          ],
        },
        {
          heading: "Open source",
          paragraphs: [
            "Money OS is free software under the GNU Affero General Public License, version 3. The source code is public; the Manual, inside the app, links to it.",
          ],
        },
        {
          heading: "Law, and changes to these terms",
          paragraphs: [
            "These terms are governed by Portuguese law. If you live elsewhere in the European Union, you keep the protection of your own country's consumer law.",
            "When these terms change, the date at the top changes. A change that affects you is announced in the app before it takes effect; if you do not accept it, you can delete your account.",
            `Questions: ${write}.`,
          ],
        },
      ],
    },
    deletion: {
      title: "Delete your Money OS account",
      intro:
        "How to erase your Money OS account and everything in it — from the app, from any browser, or, if you can no longer sign in, by asking.",
      updatedLabel: "Last updated",
      sections: [
        {
          heading: "From the app or any browser",
          paragraphs: [
            "1. Sign in to Money OS — the app, or the website in any browser.",
            "2. Open **Settings**, and under **Your account** press **Delete my account…**",
            "3. Type your email and your password, and confirm.",
            "The account is erased at once. Uninstalling the app does **not** delete the account.",
          ],
        },
        {
          heading: "If you cannot sign in",
          paragraphs: [
            "If you have lost your password, the recovery code you were given when you made the account sets a new one: **Forgot your password?** on the sign-in page.",
            `If you have lost both, ${write} from the email address of the account, asking for it to be deleted. You may be asked to confirm that the address is yours. The account is deleted within 30 days, and you are told when it has been.`,
          ],
        },
        {
          heading: "What is deleted",
          paragraphs: [
            "Everything: the sign-in, every account, balance, movement, category, budget, investment, connection, note and setting in it. Nothing is kept by Money OS afterwards.",
            "The database provider's short recovery history and the hosting provider's request records expire on their own, within days.",
          ],
        },
      ],
    },
  };
}

function pt(op: Operator): Record<LegalKind, LegalDocument> {
  // "por" joins "o" as "pelo": the sentence needs the preposition with the name.
  const byWho = op.name ? `por ${op.name}, particular, em Portugal` : "pelo particular, em Portugal, que gere este site";
  const write = op.email
    ? `escreve para ${op.email}`
    : "escreve para o endereço de contacto da página da Money OS no Google Play";
  return {
    privacy: {
      title: "Política de privacidade",
      intro:
        "O que a Money OS guarda sobre ti, porquê, quem mais lhe toca, e como o recuperar ou apagar. Escrita para a app tal como funciona hoje, em palavras simples.",
      updatedLabel: "Última atualização",
      sections: [
        {
          heading: "Quem é responsável",
          paragraphs: [
            `A Money OS é gerida ${byWho}, que decide como os teus dados são usados (o "responsável pelo tratamento", no RGPD). Para qualquer assunto desta página, ${write}.`,
          ],
        },
        {
          heading: "O que é guardado",
          paragraphs: [
            "**A tua conta:** o teu email; uma forma baralhada (um hash) de uma chave que o teu aparelho deriva da tua palavra-passe — a palavra-passe nunca sai do teu aparelho; um hash do teu código de recuperação; quando a conta foi criada; e quantas palavras-passe erradas foram escritas há pouco, para travar tentativas de adivinhar.",
            "**O que registas:** as contas, saldos, movimentos, categorias, orçamentos, investimentos, notas e outros registos que escreves ou importas, e o nome e uma impressão digital (hash) de cada ficheiro que importas, para o mesmo extrato não entrar duas vezes. Ficam as linhas lidas de um ficheiro importado; o ficheiro em si não.",
            "**Endereços de carteiras** que acrescentas para acompanhar uma conta pública numa blockchain, como um endereço Hyperliquid.",
            "**O site publicado não aceita chaves de API de corretoras.** As ligações que precisam de chave só funcionam numa cópia da Money OS a correr no teu próprio computador.",
            "**No teu navegador ou na app:** um cookie de sessão (dura até a conta passar 30 dias sem uso), um cookie com a tua língua, e preferências de apresentação, como o tema, os painéis abertos e a opção de fechar os primeiros passos desta conta neste aparelho, guardadas no armazenamento do próprio navegador.",
            "**Se abrires os exemplos:** um cookie necessário lembra que os estás a ver e acaba quando sais deles ou fechas o navegador. As pessoas, contas e valores mostrados são inventados, nenhuma conta é criada e nada do que escreves lá fica guardado.",
            "Se escolheres entrar com QR, um cookie necessário associa o pedido ao teu navegador durante cinco minutos. O servidor guarda temporariamente hashes dos códigos, a validade, o número de tentativas e, após aprovação, a conta e a hora da sessão que aprovou. A utilização com sucesso ou o cancelamento apaga o pedido; pedidos expirados são removidos quando outro QR é criado. Ler o QR não inicia uma sessão: é necessária aprovação num aparelho onde já entraste.",
            "**Widgets Android:** os últimos valores financeiros lidos, com os nomes das próximas contas e subscrições e os títulos dos alertas, ficam guardados no telemóvel, com a hora da leitura, para aparecerem sem ligação. Esconder os valores nos widgets muda o que mostram, não o que fica guardado. Essa cópia é removida quando uma atualização deteta que a sessão já não é aceite ou que não há site configurado. As notificações de alertas financeiros também são retiradas quando a sua atualização deteta isto; perder apenas a ligação não as apaga.",
            "**Registos técnicos:** como em qualquer site, o fornecedor de alojamento regista os pedidos — endereço IP, hora, página pedida — e guarda-os pouco tempo, para manter e proteger o serviço.",
            "**Tentativas de entrada:** para impedir que uma ligação adivinhe palavras-passe ou crie contas em massa, o serviço conta as tentativas de entrar, de criar conta e de recuperar o acesso, por ligação. Guarda uma impressão digital irreversível do endereço da ligação — não o próprio endereço — com a hora, e apaga-a ao fim de um dia.",
            "**Proteção contra registos automáticos:** no site alojado na Vercel, o BotID usa sinais técnicos do navegador e dos pedidos e pode usar cookies de segurança necessários para verificar pedidos de criação de conta. A Money OS não acrescenta campos do registo nem dados financeiros à sua chamada de verificação do BotID.",
            "**Falhas do servidor:** a Money OS também escreve nos registos do alojamento a hora, uma categoria genérica de erro, o método HTTP e o tipo de operação. Estes eventos adicionais excluem conteúdo dos pedidos, endereços, identificadores de contas, valores financeiros, palavras-passe e mensagens de erro. Não são enviados a outro fornecedor de relatórios. O tipo de página que falhou e a hora ficam também na base de dados durante 30 dias, para quem gere o site ver que algo falhou.",
            "**Ajuda e opinião:** o que nos escreves na app, o assunto e a hora ficam guardados com a tua conta, com a versão da app e o modelo do telemóvel, a não ser que desmarques essa opção. Quem gere o site lê a mensagem para resolver o problema e pode responder para o email da tua conta. A app nunca junta saldos nem movimentos. É apagado quando eliminas a conta.",
          ],
        },
        {
          heading: "O que não é feito com eles",
          paragraphs: [
            "Sem publicidade, sem análise de audiências, sem venda nem partilha para marketing, sem perfis publicitários, e sem usar os teus registos para treinar IA. A Money OS não movimenta dinheiro nem dá conselhos de investimento.",
          ],
        },
        {
          heading: "Porquê, e com que fundamento",
          paragraphs: [
            "Para te prestar o serviço que pediste ao criar a conta — guardar e mostrar os teus registos —, ou seja, a execução do nosso acordo (artigo 6.º, n.º 1, alínea b) do RGPD).",
            "Para manter o serviço seguro e a funcionar — os registos técnicos e o limite de palavras-passe erradas —, um interesse legítimo (alínea f) do mesmo artigo).",
          ],
        },
        {
          heading: "Quem mais lhes toca",
          paragraphs: [
            "A **Vercel** corre o site. A **Neon** corre a base de dados, em servidores da Amazon Web Services em Frankfurt, na Alemanha, onde os dados ficam guardados cifrados. Ambas atuam só segundo as nossas instruções. A Vercel é uma empresa dos EUA, por isso parte do tratamento pode envolver os Estados Unidos, com as garantias que o RGPD exige para essas transferências (o Quadro de Privacidade de Dados UE–EUA e as cláusulas contratuais-tipo da Comissão Europeia).",
            "Para mostrar preços, câmbios e logótipos, o servidor pergunta a serviços de dados de mercado, como o Yahoo Finance, o Stooq e o Frankfurter, ao serviço de logótipos da Parqet e aos sites das próprias criptomoedas pelos símbolos e moedas em causa. Não lhes é dito quem pergunta.",
            "Na Biblioteca, o teu navegador reproduz vídeos do YouTube no modo de privacidade melhorada; o YouTube vê o teu endereço IP e o vídeo pedido. As ligações para corretoras e outros sites abrem-nos com os termos e políticas de privacidade deles.",
          ],
        },
        {
          heading: "Quem pode ver os teus registos",
          paragraphs: [
            "Nenhum outro utilizador. A própria base de dados separa as linhas de cada pessoa, por isso outra conta não consegue ler as tuas, nem por um erro no código da app.",
            "Quem gere o site administra a base de dados e tem, por isso, acesso técnico a ela. Esse acesso só é usado para manter o serviço a funcionar, para corrigir um problema que comuniques, ou quando a lei o exige. Os teus registos não têm cifragem de ponta a ponta, e nenhum sistema é perfeitamente seguro.",
          ],
        },
        {
          heading: "Durante quanto tempo",
          paragraphs: [
            "Enquanto a tua conta existir. Apagar a conta apaga tudo o que está nela de imediato. O fornecedor da base de dados guarda um histórico curto e contínuo para recuperar de avarias, e as cópias que lá estejam desaparecem à medida que esse histórico avança, em poucos dias. Os registos do alojamento expiram sozinhos da mesma forma.",
          ],
        },
        {
          heading: "Os teus direitos",
          paragraphs: [
            "Podes ver e corrigir tudo na própria app. Em **Definições → Os teus dados** tens uma cópia completa (um ficheiro de backup, e CSV para movimentos e posições). Em **Definições → A tua conta → Apagar a minha conta** apagas a conta e tudo o que está nela; como o fazer sem a app está na página sobre apagar a conta.",
            `Podes também pedir acesso, retificação, apagamento, limitação ou uma cópia dos teus dados, ou opor-te ao seu uso: ${write}. Tens resposta no prazo de um mês. Podes apresentar queixa à Comissão Nacional de Proteção de Dados, a CNPD (${CNPD}), ou à autoridade do país onde vives.`,
          ],
        },
        {
          heading: "Idade",
          paragraphs: ["A Money OS é para adultos. Não cries uma conta se tiveres menos de 18 anos."],
        },
        {
          heading: "Alterações",
          paragraphs: [
            "Quando esta política muda, a data no topo muda com ela. Uma alteração ao que é guardado ou a quem lhe toca é anunciada na app antes de entrar em vigor.",
          ],
        },
      ],
    },
    terms: {
      title: "Termos de utilização",
      intro: "O acordo entre ti e quem gere este site, quando crias uma conta Money OS.",
      updatedLabel: "Última atualização",
      sections: [
        {
          heading: "O que é a Money OS",
          paragraphs: [
            `A Money OS é uma ferramenta para registar e organizar o dinheiro que já tens: contas, gastos, orçamentos e investimentos. É disponibilizada ${byWho}.`,
            "**Só lê.** Não compra, não vende, não transfere nem levanta dinheiro. Não é um banco, uma corretora, um custodiante nem um consultor de investimento, e nada nela é uma recomendação para comprar, vender ou manter o que quer que seja.",
          ],
        },
        {
          heading: "Os valores",
          paragraphs: [
            "Preços, câmbios e o que é importado vêm de outras fontes e podem estar atrasados, incompletos ou errados. Um preço ou câmbio que a app não tem aparece como desconhecido, não como zero. Confirma com o teu banco ou corretora antes de decidir alguma coisa com base num valor daqui.",
          ],
        },
        {
          heading: "A tua conta",
          paragraphs: [
            "Uma conta por pessoa, com um email que possas usar. Guarda bem a palavra-passe e o código de recuperação: ninguém, nem quem gere este site, te pode dizer qualquer um deles, e uma conta cuja palavra-passe e código de recuperação se perderam não pode voltar a ser aberta.",
            "És responsável pelo que registas. Não uses a Money OS para violar a lei, para chegar aos dados de outra pessoa, para sobrecarregar ou atacar o serviço, nem para criar contas de forma automática.",
          ],
        },
        {
          heading: "Gratuita, e ainda em testes",
          paragraphs: [
            "A Money OS é gratuita. Está em testes e vai mudar: funcionalidades podem ser acrescentadas, alteradas ou retiradas, e o serviço pode parar ou terminar. Antes de terminar, és avisado na app, com tempo para descarregares os teus dados.",
          ],
        },
        {
          heading: "Responsabilidade",
          paragraphs: [
            "O serviço é prestado tal como está, com cuidado mas sem a promessa de estar sempre disponível ou sem erros. Na medida em que a lei o permite, quem o gere não responde por perdas resultantes de decisões tomadas com base nele. Nada aqui limita uma responsabilidade que a lei não permite limitar, nem os teus direitos enquanto consumidor.",
          ],
        },
        {
          heading: "Fim",
          paragraphs: [
            "Podes apagar a tua conta quando quiseres, o que apaga tudo o que está nela. Uma conta usada contra estes termos pode ser encerrada; salvo quando isso for inseguro ou ilegal, és informado do motivo e tens oportunidade de descarregar os teus dados antes.",
          ],
        },
        {
          heading: "Código aberto",
          paragraphs: [
            "A Money OS é software livre, com a licença GNU Affero General Public License, versão 3. O código é público; o Manual, dentro da app, tem a ligação.",
          ],
        },
        {
          heading: "Lei aplicável, e alterações a estes termos",
          paragraphs: [
            "Estes termos regem-se pela lei portuguesa. Se vives noutro país da União Europeia, manténs a proteção da lei do consumidor do teu país.",
            "Quando estes termos mudam, a data no topo muda. Uma alteração que te afete é anunciada na app antes de entrar em vigor; se não a aceitares, podes apagar a tua conta.",
            `Dúvidas: ${write}.`,
          ],
        },
      ],
    },
    deletion: {
      title: "Apagar a tua conta Money OS",
      intro:
        "Como apagar a tua conta Money OS e tudo o que está nela — na app, em qualquer navegador, ou, se já não consegues entrar, pedindo.",
      updatedLabel: "Última atualização",
      sections: [
        {
          heading: "Na app ou em qualquer navegador",
          paragraphs: [
            "1. Entra na Money OS — na app, ou no site em qualquer navegador.",
            "2. Abre **Definições** e, em **A tua conta**, carrega em **Apagar a minha conta…**",
            "3. Escreve o teu email e a tua palavra-passe, e confirma.",
            "A conta é apagada de imediato. Desinstalar a app **não** apaga a conta.",
          ],
        },
        {
          heading: "Se não consegues entrar",
          paragraphs: [
            "Se perdeste a palavra-passe, o código de recuperação que recebeste ao criar a conta define uma nova: **Esqueceste a palavra-passe?** na página de entrada.",
            `Se perdeste as duas coisas, ${write} a partir do email da conta, a pedir que seja apagada. Podemos pedir-te que confirmes que o endereço é teu. A conta é apagada no prazo de 30 dias, e és avisado quando estiver.`,
          ],
        },
        {
          heading: "O que é apagado",
          paragraphs: [
            "Tudo: o acesso, e todas as contas, saldos, movimentos, categorias, orçamentos, investimentos, ligações, notas e definições. A Money OS não guarda nada depois.",
            "O histórico curto de recuperação do fornecedor da base de dados e os registos de pedidos do alojamento expiram sozinhos, em poucos dias.",
          ],
        },
      ],
    },
  };
}
