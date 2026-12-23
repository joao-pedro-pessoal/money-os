import type { DemoLanguage } from "./identity";

/**
 * A year of money for someone who does not exist. Every name, shop and figure
 * is invented. Pure, and the same for the same day, so the examples can be
 * rebuilt each day and always end today.
 */
const cents = (n: number) => Math.round(n * 100) / 100;

const WORDS = {
  pt: {
    accounts: ["Conta à ordem", "Poupança", "Carteira"], bank: "Banco Norte", wallet: "Dinheiro",
    categories: { salary: "Salário", freelance: "Trabalhos extra", interest: "Juros", rent: "Renda", utilities: "Contas da casa", subscriptions: "Subscrições", groceries: "Supermercado", dining: "Restaurantes", transport: "Transportes", leisure: "Lazer", shopping: "Compras", travel: "Viagens" },
    employer: "Estúdio Clara", design: "Logótipo", rentLine: "Renda da casa", pass: "Passe mensal", energy: "Luz e gás", phone: "Telemóvel", gym: "Ginásio Pulso", films: "Filmes Já", music: "Música Mais", cloud: "Nuvem Mais",
    shops: ["Mercado da Esquina", "Cesto Verde", "Frescos da Vila"], places: ["Bistrô Oliva", "Sushi Sakura", "Café do Largo"], outings: ["Cinema Central", "Concerto no Jardim"], stores: ["Loja de Roupa", "Papelaria Azul"],
    trip: "Férias na costa", repair: "Arranjo do carro", savedInterest: "Juros da poupança", monthlySavings: "Poupança do mês",
    budgets: ["Supermercado", "Restaurantes", "Lazer", "Compras"], goals: ["Fundo de emergência", "Viagem ao Japão", "Computador novo"], refund: "Reembolso do IRS", loan: "Crédito de estudos",
  },
  en: {
    accounts: ["Everyday", "Savings", "Wallet"], bank: "Northbank", wallet: "Cash",
    categories: { salary: "Salary", freelance: "Freelance", interest: "Interest", rent: "Rent", utilities: "Utilities", subscriptions: "Subscriptions", groceries: "Groceries", dining: "Dining out", transport: "Transport", leisure: "Entertainment", shopping: "Shopping", travel: "Travel" },
    employer: "Brightline Studio", design: "Logo design", rentLine: "Rent", pass: "Metro monthly pass", energy: "Brightwave Energy", phone: "Phone plan", gym: "Pulse Gym", films: "StreamBox", music: "Tune Music", cloud: "CloudVault",
    shops: ["Green Basket", "FreshMart", "Corner Grocer"], places: ["Olive Bistro", "Sakura Sushi", "The Daily Grind"], outings: ["Odeon Cinema", "Live at the Roxy"], stores: ["Urban Threads", "Paper & Co"],
    trip: "Coast holiday", repair: "Car repair", savedInterest: "Savings interest", monthlySavings: "Monthly savings",
    budgets: ["Groceries", "Dining out", "Fun", "Shopping"], goals: ["Emergency fund", "Japan trip", "New laptop"], refund: "Tax refund", loan: "Student loan",
  },
} as const;

type Category = keyof (typeof WORDS)["en"]["categories"];
type AccountKey = "main" | "savings" | "cash";
type EntryType = "income" | "expense" | "transfer";
interface Entry { id: string; date: Date; account: AccountKey; amount: number; type: EntryType; category: Category | null; merchant: string }

export function demoData(language: DemoLanguage, today: Date) {
  const w = WORDS[language];
  let made = 0;
  const id = (kind: string) => `demo-${language}-${kind}-${++made}`;
  let state = 20261221;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const between = (low: number, high: number) => cents(low + random() * (high - low));
  const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const at = (monthsAgo: number, day: number) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - monthsAgo, day, 12));
  /** The end of the day `today` is in, so an entry dated today at noon is in from the morning. */
  const now = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), 23, 59));

  const fixed = new Set<Category>(["rent", "utilities", "subscriptions"]);
  const income = new Set<Category>(["salary", "freelance", "interest"]);
  const category = Object.fromEntries((Object.keys(w.categories) as Category[]).map(key => [key, id("cat")])) as Record<Category, string>;
  const categories = (Object.keys(w.categories) as Category[]).map(key => ({
    id: category[key], name: w.categories[key], kind: income.has(key) ? "income" : "expense", fixed: fixed.has(key),
  }));

  const start: Record<AccountKey, number> = { main: 1260, savings: 4100, cash: 85 };
  const account: Record<AccountKey, string> = { main: id("acc"), savings: id("acc"), cash: id("acc") };

  const entries: Entry[] = [];
  const add = (date: Date, key: AccountKey, amount: number, type: EntryType, kind: Category | null, merchant: string) => {
    const entry = { id: id("tx"), date, account: key, amount: cents(amount), type, category: kind, merchant };
    // Drawn from the generator either way, so the past does not change as the month goes on.
    if (date <= now) entries.push(entry);
    return entry.id;
  };
  const transfers: { id: string; fromTransactionId: string; toTransactionId: string }[] = [];
  for (let m = 11; m >= 0; m--) {
    add(at(m, 1), "main", 2350, "income", "salary", w.employer);
    add(at(m, 1), "main", -980, "expense", "rent", w.rentLine);
    add(at(m, 2), "main", -40, "expense", "transport", w.pass);
    add(at(m, 4), "main", -between(48, 74), "expense", "utilities", w.energy);
    add(at(m, 6), "main", -29.99, "expense", "utilities", w.phone);
    add(at(m, 7), "main", -29.9, "expense", "subscriptions", w.gym);
    add(at(m, 12), "main", -12.99, "expense", "subscriptions", w.films);
    add(at(m, 15), "main", -10.99, "expense", "subscriptions", w.music);
    add(at(m, 18), "main", -2.99, "expense", "subscriptions", w.cloud);
    for (const day of [3, 8, 13, 17, 20, 26]) add(at(m, day), "main", -between(34, 62), "expense", "groceries", pick(w.shops));
    for (const day of [5, 10, 16, 21, 27]) add(at(m, day), "main", -between(11, 34), "expense", "dining", pick(w.places));
    add(at(m, 14), "main", -between(16, 38), "expense", "leisure", pick(w.outings));
    add(at(m, 19), "main", -between(28, 76), "expense", "shopping", pick(w.stores));
    if (m % 3 === 0) add(at(m, 11), "main", between(260, 420), "income", "freelance", w.design);
    if (m === 5) add(at(m, 23), "main", -742.6, "expense", "travel", w.trip);
    if (m === 8) add(at(m, 22), "main", -468, "expense", "transport", w.repair);
    add(at(m, 28), "savings", between(9, 14), "income", "interest", w.savedInterest);
    if (at(m, 9) <= now) {
      const from = add(at(m, 9), "main", -500, "transfer", null, w.monthlySavings);
      const to = add(at(m, 9), "savings", 500, "transfer", null, w.monthlySavings);
      transfers.push({ id: id("trf"), fromTransactionId: from, toTransactionId: to });
    }
  }

  const balanceAt = (key: AccountKey, date: Date) =>
    cents(entries.filter(e => e.account === key && e.date <= date).reduce((sum, e) => sum + e.amount, start[key]));
  const keys = Object.keys(account) as AccountKey[];

  const accounts = keys.map((key, i) => ({
    id: account[key], institution: key === "cash" ? w.wallet : w.bank, name: w.accounts[i], accountType: key === "cash" ? "cash" : "bank",
    currency: "EUR", balance: String(balanceAt(key, now)), balanceMeaning: "cash_only", lastManualUpdate: today,
    // A second apart, so the list keeps this order.
    createdAt: new Date(at(11, 1).getTime() + i * 1000),
  }));
  const transactions = entries.map(e => ({
    id: e.id, date: e.date, amount: String(e.amount), currency: "EUR", accountId: account[e.account], type: e.type,
    categoryId: e.category && category[e.category], merchant: e.type === "transfer" ? null : e.merchant, description: e.merchant, source: "manual" as const, createdAt: e.date,
  }));
  // Month-end readings, so the line on the first card is the year and not one day of it.
  const snapshots = Array.from({ length: 12 }, (_, i) => (i === 11 ? today : at(10 - i, 0))).flatMap(when => keys.map(key => {
    const balance = String(balanceAt(key, when === today ? now : when));
    return { id: id("snap"), accountId: account[key], timestamp: when, balance, currency: "EUR", baseCurrency: "EUR", rate: "1", valueInBase: balance };
  }));

  const limits: [number, Category][] = [[330, "groceries"], [160, "dining"], [60, "leisure"], [120, "shopping"]];
  const budgets = limits.map(([limit], i) => ({ id: id("bud"), name: w.budgets[i], limitAmount: String(limit), period: "monthly", anchorDate: at(11, 1) }));
  const budgetCategories = limits.map(([, key], i) => ({ budgetId: budgets[i].id, categoryId: category[key] }));

  const saved: [number, number][] = [[6000, 4500], [3000, 2160], [1400, 910]];
  const buckets = saved.map(([target], i) => ({ id: id("goal"), name: w.goals[i], targetAmount: String(target), priority: String(i + 1) }));
  const bucketAllocations = saved.map(([, amount], i) => ({ id: id("alloc"), bucketId: buckets[i].id, accountId: account.savings, amount: String(amount) }));

  const plans: [string, number, number, Category][] = [
    [w.gym, 29.9, 7, "subscriptions"], [w.films, 12.99, 12, "subscriptions"], [w.music, 10.99, 15, "subscriptions"], [w.cloud, 2.99, 18, "subscriptions"], [w.phone, 29.99, 6, "utilities"],
  ];
  const subscriptions = plans.map(([name, amount, day, key]) => ({
    // Dated ahead: this month's charge is already among the entries.
    id: id("sub"), name, amount: String(amount), currency: "EUR", cadence: "monthly", accountId: account.main, categoryId: category[key], nextChargeAt: at(at(0, day) <= now ? -1 : 0, day),
  }));
  const refundDay = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 9, 12));
  const expectedMoney = [{ id: id("exp"), name: w.refund, amount: "186.4", currency: "EUR", accountId: account.main, categoryId: null, arrival: "once", expectedAt: refundDay, nextAt: refundDay }];
  const liabilities = [{ id: id("debt"), name: w.loan, kind: "student", balance: "1850", currency: "EUR", apr: "2.5", monthlyPayment: "75" }];

  return { categories, accounts, transactions, transfers, snapshots, budgets, budgetCategories, buckets, bucketAllocations, subscriptions, expectedMoney, liabilities };
}
