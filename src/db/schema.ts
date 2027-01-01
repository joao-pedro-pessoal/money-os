import {
  pgTable,
  text,
  timestamp,
  numeric,
  boolean,
  pgEnum,
  primaryKey,
  unique,
  integer,
  index,
  pgPolicy,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

// ---------- Enums ----------
export const transactionTypeEnum = pgEnum("transaction_type", [
  "income",
  "expense",
  "transfer",
  "investment_contribution",
]);

// "bank": read from a bank connection. What identifies it at the bank is in bank_movement_links.
export const importSourceEnum = pgEnum("import_source", ["manual", "csv", "bank"]);

// ---------- Users ----------
/**
 * Everyone with an account on this site.
 *
 * Every table of someone's money carries `user_id` and Postgres itself keeps
 * each person to their own rows (row-level security, in the migrations): the
 * app sets `app.user_id` on each connection it hands out (src/db/client.ts),
 * and a query that forgets to filter still sees one person's rows, never two.
 *
 * The password is never stored or even received: the page derives a sign-in
 * key from it (lib/accounts/credentials.ts) and this keeps a slow hash of that
 * key. "legacy" marks a hash of a password itself, from accounts made before —
 * moved to a key at their next sign-in.
 */
export const users = pgTable("users", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  /** Null only on the owner's row, until its first sign-in claims it (see OWNER_USER_ID). */
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  passwordKind: text("password_kind").notNull().default("keyed"), // "keyed" | "legacy" | "google" (no password yet)
  /** Invalidates pending identity changes after recovery or a method change. */
  authVersion: integer("auth_version").notNull().default(0),
  /** sha256 of the recovery code shown once at sign-up; how a forgotten password is replaced. */
  recoveryHash: text("recovery_hash"),
  failedLogins: integer("failed_logins").notNull().default(0),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  /** "Log out other devices": sessions issued before this are refused. */
  sessionsNotBefore: timestamp("sessions_not_before", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * The owner's account. Everything recorded while this was a one-person app
 * belongs to it; the migration that introduced accounts gave it all to this
 * row, whose email and password are set at the owner's first sign-in with
 * APP_EMAIL and APP_PASSWORD.
 */
export const OWNER_USER_ID = "owner";

// Authentication metadata, deliberately readable before sign-in like users.
// Only internal, capability-checked authentication helpers access these tables.
export const authIdentities = pgTable("auth_identities", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  issuer: text("issuer").notNull(),
  subject: text("subject").notNull(),
  email: text("email").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [unique("auth_identity_subject_unique").on(t.issuer, t.subject), unique("auth_identity_user_issuer_unique").on(t.userId, t.issuer)]);

export const googleAuthRequests = pgTable("google_auth_requests", {
  id: text("id").primaryKey(),
  browserHash: text("browser_hash").notNull(),
  mode: text("mode").notNull(),
  intent: text("intent").notNull(),
  purpose: text("purpose"),
  nativeChallenge: text("native_challenge"),
  nonce: text("nonce").notNull(),
  destination: text("destination").notNull(),
  targetUserId: text("target_user_id").references(() => users.id, { onDelete: "cascade" }),
  targetVersion: integer("target_version"),
  sessionHash: text("session_hash"),
  subject: text("subject"),
  email: text("email"),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("google_auth_requests_expiry_idx").on(t.expiresAt)]);

// Short-lived authentication handshakes, not financial rows. Before approval
// there is no owner; actions require independent high-entropy capabilities.
export const qrSignIns = pgTable("qr_sign_ins", {
  id: text("id").primaryKey(),
  requesterHash: text("requester_hash").notNull(),
  approvalHash: text("approval_hash").notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  approvedUserId: text("approved_user_id").references(() => users.id, { onDelete: "cascade" }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approverIssuedAt: timestamp("approver_issued_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("qr_sign_ins_expiry_idx").on(t.expiresAt)]);

// Attempts to sign in, sign up or recover, counted per connection before anyone
// is signed in (lib/accounts/attempts.ts). `origin` is a keyed one-way hash of
// the connection's address, never the address; rows go after a day.
export const requestLimits = pgTable("request_limits", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  action: text("action").notNull(),
  origin: text("origin").notNull(),
  at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("request_limits_lookup_idx").on(t.action, t.origin, t.at), index("request_limits_at_idx").on(t.at)]);

// Internal distributed admission state, never financial backup data. Keys are
// HMAC fingerprints; history/leases contain only times and random execution IDs.
export const workGates = pgTable("work_gates", {
  key: text("key").primaryKey(),
  history: text("history").notNull().default("[]"),
  leases: text("leases").notNull().default("[]"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [index("work_gates_updated_idx").on(t.updatedAt)]);

// Recomputable private read snapshots, never part of a financial restore.
// Unlike quota counters, these contain financial figures and must obey RLS.
export const privateSnapshots = pgTable("private_snapshots", {
  userId: ownedBy(),
  key: text("key").notNull(),
  payload: text("payload"),
  generatedAt: timestamp("generated_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  leaseToken: text("lease_token"),
  leaseUntil: timestamp("lease_until", { withTimezone: true }).notNull(),
}, t => [
  primaryKey({ columns: [t.userId, t.key] }),
  index("private_snapshots_expiry_idx").on(t.expiresAt),
  pgPolicy("own_rows", { for: "all", to: "public", using: sql`${t.userId} = current_setting('app.user_id', true)`, withCheck: sql`${t.userId} = current_setting('app.user_id', true)` }),
]).enableRLS();

/**
 * Whose row this is. Filled by Postgres from the connection's `app.user_id`,
 * so an insert never names it and can never name someone else — and an insert
 * with no one signed in fails rather than landing anywhere.
 */
function ownedBy() {
  return text("user_id")
    .notNull()
    .default(sql`current_setting('app.user_id')`)
    .references(() => users.id, { onDelete: "cascade" });
}

// ---------- Account ----------
export const accounts = pgTable("accounts", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  institution: text("institution").notNull(),
  name: text("name").notNull(),
  accountType: text("account_type").notNull(), // bank, broker, exchange, cash, other
  currency: text("currency").notNull().default("EUR"),
  balance: numeric("balance", { precision: 18, scale: 2 }).notNull().default("0"),
  // What `balance` actually means: "cash_only" (idle cash, positions add on
  // top), "includes_positions" (the broker's total, positions already in), or
  // "bank_and_broker" (one account that is both, split by `investedValue`).
  // The manual equivalent of a connector's `balancesAreSeparatePool`. Defaults
  // to the historical assumption so existing rows keep their meaning.
  balanceMeaning: text("balance_meaning").notNull().default("cash_only"),
  /**
   * For "bank_and_broker": how much of `balance` is invested.
   *
   * Trade Republic is one account holding spendable money and ETFs together.
   * Splitting it into two accounts works arithmetically but forces one half to
   * lie about its nature — the card money counting as invested, or the ETFs
   * counting as capital-guaranteed. One balance plus this figure keeps the
   * account whole and the Net Worth split honest.
   *
   * Declared, never inferred from positions. Null means not yet said.
   */
  investedValue: numeric("invested_value", { precision: 18, scale: 2 }),
  // Annual rate this account pays, as a percentage. Lets the app work out what
  // interest a period should produce, so what the bank actually paid can be
  // checked instead of only recorded.
  apr: numeric("apr", { precision: 6, scale: 3 }),
  // 365 or 360. Not cosmetic: 360 pays ~1.4% more for the same rate.
  aprDayCount: numeric("apr_day_count", { precision: 3, scale: 0 }).default("365"),
  // Tax withheld at source on interest, as a percentage. The user's own figure —
  // the app has no business assuming anyone's tax.
  interestWithholdingPercent: numeric("interest_withholding_percent", { precision: 5, scale: 2 }),
  /**
   * How much of this account's spare cash is investing money, as a percentage.
   *
   * The cash sitting in a broker waiting to buy something is not the same as
   * the cash in your current account, even though both are "free". Counting it
   * as spendable overstates what you could live on — the dashboard's free-cash
   * figure is the one people check before committing to something.
   *
   * A percentage rather than a flag because accounts are rarely all one thing:
   * an exchange can hold both a trading float and money you're about to
   * withdraw. Null means it has never been set, which the app reports as
   * unknown rather than assuming either extreme.
   */
  portfolioCashPercent: numeric("portfolio_cash_percent", { precision: 5, scale: 2 }),
  notes: text("notes"),
  icon: text("icon"),
  active: boolean("active").notNull().default(true),
  lastManualUpdate: timestamp("last_manual_update", { withTimezone: true }).defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Category / Subcategory ----------
export const categories = pgTable("categories", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
  kind: text("kind").notNull(), // "income" | "expense"
  // Does money in this category arrive or leave whether you act or not?
  // Rent and salary are fixed; groceries and freelance are not. Set on the
  // category rather than per transaction so it needs deciding once — the cost
  // is that a genuinely mixed category lands entirely on one side.
  fixed: boolean("fixed").notNull().default(false),
}, (t) => [unique("categories_user_name").on(t.userId, t.name)]);

export const subcategories = pgTable("subcategories", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  categoryId: text("category_id")
    .notNull()
    .references(() => categories.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
});

// ---------- Tags ----------
export const tags = pgTable("tags", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
}, (t) => [unique("tags_user_name").on(t.userId, t.name)]);

export const transactionTags = pgTable(
  "transaction_tags",
  {
  userId: ownedBy(),
    transactionId: text("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.transactionId, t.tagId] })]
);

// ---------- Transaction ----------
export const transactions = pgTable("transactions", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  discountAmount: numeric("discount_amount", { precision: 18, scale: 2 }).notNull().default("0"),
  cashbackExpected: numeric("cashback_expected", { precision: 18, scale: 2 }).notNull().default("0"),
  cashbackForId: text("cashback_for_id").references((): AnyPgColumn => transactions.id, { onDelete: "set null" }),
  date: timestamp("date", { withTimezone: true }).notNull(),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("EUR"),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  type: transactionTypeEnum("type").notNull(),
  categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
  subcategoryId: text("subcategory_id").references(() => subcategories.id, { onDelete: "set null" }),
  merchant: text("merchant"),
  description: text("description"),
  notes: text("notes"),
  isRecurring: boolean("is_recurring").notNull().default(false),
  source: importSourceEnum("source").notNull().default("manual"),
  externalId: text("external_id"),
  importId: text("import_id").references(() => imports.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("transactions_user_id").on(t.userId)]);

// ---------- Transfer (links two transaction legs) ----------
export const transfers = pgTable("transfers", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  fromTransactionId: text("from_transaction_id")
    .notNull()
    .references(() => transactions.id, { onDelete: "cascade" }),
  toTransactionId: text("to_transaction_id")
    .notNull()
    .references(() => transactions.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Bucket ----------
export const buckets = pgTable("buckets", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
  description: text("description"),
  icon: text("icon"),
  color: text("color"),
  // Lower is more important. Drives the order money is distributed in: the
  // emergency fund fills before the holiday fund, which is the entire point of
  // ranking goals rather than just listing them.
  priority: numeric("priority", { precision: 4, scale: 0 }).notNull().default("0"),
  targetAmount: numeric("target_amount", { precision: 18, scale: 2 }),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- BucketAllocation ----------
export const bucketAllocations = pgTable("bucket_allocations", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  bucketId: text("bucket_id")
    .notNull()
    .references(() => buckets.id, { onDelete: "cascade" }),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull().default("0"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- InterestPayment ----------
export const interestPayments = pgTable("interest_payments", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  date: timestamp("date", { withTimezone: true }).notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- AccountSnapshot ----------
/**
 * A balance as it was, converted as it was.
 *
 * `balance` is the amount in the account's own currency. The conversion is
 * FROZEN here, with the rate that produced it, because a converted figure is
 * only true at the moment it was converted. Refreshing rates changes what
 * things are worth now; it must never rewrite what they were worth then.
 */
export const accountSnapshots = pgTable("account_snapshots", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  timestamp: timestamp("timestamp", { withTimezone: true }).defaultNow().notNull(),
  balance: numeric("balance", { precision: 18, scale: 2 }).notNull(),
  currency: text("currency"),
  baseCurrency: text("base_currency"),
  // Units of baseCurrency per 1 unit of currency, at snapshot time.
  rate: numeric("rate", { precision: 20, scale: 8 }),
  rateSource: text("rate_source"),
  // When the rate was fetched, not when the snapshot was taken.
  rateDate: timestamp("rate_date", { withTimezone: true }),
  valueInBase: numeric("value_in_base", { precision: 18, scale: 2 }),
  // True for rows written before conversions were frozen. Those are charted at
  // today's rate and marked approximate rather than dropped or trusted.
  backfilled: boolean("backfilled").notNull().default(false),
}, (t) => [index("account_snapshots_user_id").on(t.userId)]);

// ---------- Import ----------
export const imports = pgTable("imports", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  accountId: text("account_id").references(() => accounts.id, { onDelete: "set null" }),
  fileName: text("file_name").notNull(),
  columnMapping: text("column_mapping"), // JSON string
  rowsImported: numeric("rows_imported", { precision: 10, scale: 0 }).notNull().default("0"),
  rowsDuplicated: numeric("rows_duplicated", { precision: 10, scale: 0 }).notNull().default("0"),
  rowsIgnored: numeric("rows_ignored", { precision: 10, scale: 0 }).notNull().default("0"),
  // Integrity record. A statement that passed through an AI can lose a row
  // silently — you cannot see the transaction that isn't there. The hash
  // identifies the exact file, and the sums prove what it contained.
  fileHash: text("file_hash"),
  rowsInFile: numeric("rows_in_file", { precision: 10, scale: 0 }),
  debitTotal: numeric("debit_total", { precision: 18, scale: 2 }),
  creditTotal: numeric("credit_total", { precision: 18, scale: 2 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- AuditLog ----------
export const auditLog = pgTable("audit_log", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  action: text("action").notNull(),
  details: text("details"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index("audit_log_user_id").on(t.userId)]);

// ---------- Investment Portfolio ----------
// A Holding is money put at risk in the market — unrealized value, not
// guaranteed. It points at an Account purely as a LOCATION (which broker or
// wallet holds it). No double counting: an account's `balance` is idle cash
// only, positions live here and are added on top, so the two never overlap.

// ---------- Playlist (a named group of positions, e.g. "Reforma") ----------
export const playlists = pgTable("playlists", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
  description: text("description"),
  color: text("color"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [unique("playlists_user_name").on(t.userId, t.name)]);

// ---------- Watchlist (assets being followed, NOT owned) ----------
// Deliberately a separate table from `holdings`: nothing here has a quantity or
// a cost basis, so it can never leak into portfolio value or Net Worth.
export const watchlistItems = pgTable("watchlist_items", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  symbol: text("symbol").notNull(),
  name: text("name"),
  assetType: text("asset_type"),
  currentPrice: numeric("current_price", { precision: 18, scale: 4 }),
  targetPrice: numeric("target_price", { precision: 18, scale: 4 }),
  currency: text("currency").notNull().default("EUR"),
  notes: text("notes"),
  /** Replaced by `playlistIds`; still read by the version published before it. Dropped once that is gone. */
  legacyPlaylistId: text("playlist_id").references(() => playlists.id, { onDelete: "set null" }),
  /**
   * Every playlist this is in: one position can belong to several, and each
   * playlist counts all of it. Ids only, so deleting a playlist removes it
   * here (`deletePlaylist`) — an array element has no foreign key.
   */
  playlistIds: text("playlist_ids").array().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Symbol names ----------
/**
 * Your own name for a ticker, shown wherever the ticker is: "Physical gold"
 * for IGLAl_EQ. One per symbol and person, matched on the symbol exactly as it
 * is stored, because that is what every position, trade and watchlist row
 * carries. A label for the eye only: nothing looks an instrument up by it, and
 * the symbol itself never changes.
 */
export const symbolNames = pgTable(
  "symbol_names",
  {
    userId: ownedBy(),
    id: text("id").primaryKey().$defaultFn(() => createId()),
    symbol: text("symbol").notNull(),
    name: text("name").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique("symbol_names_user_symbol").on(t.userId, t.symbol)]
);

export const holdings = pgTable("holdings", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  symbol: text("symbol").notNull(),
  name: text("name"),
  // "long" (profit when price rises) or "short" (profit when price falls).
  direction: text("direction").notNull().default("long"),
  /** Replaced by `playlistIds`; still read by the version published before it. Dropped once that is gone. */
  legacyPlaylistId: text("playlist_id").references(() => playlists.id, { onDelete: "set null" }),
  /**
   * Every playlist this is in: one position can belong to several, and each
   * playlist counts all of it. Ids only, so deleting a playlist removes it
   * here (`deletePlaylist`) — an array element has no foreign key.
   */
  playlistIds: text("playlist_ids").array().notNull().default(sql`'{}'::text[]`),
  // Profit/loss already locked in by partial sales. Kept apart from unrealized
  // P&L so an estimate is never mixed with money actually taken off the table.
  realizedPnl: numeric("realized_pnl", { precision: 18, scale: 2 }).default("0"),
  // Which account/wallet physically holds this position. Nullable so older rows
  // (and anything imported before this link existed) stay valid. This is a
  // LOCATION label only: the account's `balance` is idle cash, positions are
  // tracked here and added on top — the two never overlap, so no double counting.
  accountId: text("account_id").references(() => accounts.id, { onDelete: "set null" }),
  platform: text("platform"),
  // cash | stablecoin | staking | crypto | stock_etf | bond | real_estate | other
  assetType: text("asset_type"),
  // Annual percentage rate for staked / yield-bearing positions (e.g. 5.25 = 5.25%).
  apr: numeric("apr", { precision: 8, scale: 4 }),
  // Rewards actually received so far on this position, in the position's currency.
  rewardsEarned: numeric("rewards_earned", { precision: 18, scale: 2 }).default("0"),
  quantity: numeric("quantity", { precision: 20, scale: 8 }).notNull(),
  avgEntryPrice: numeric("avg_entry_price", { precision: 18, scale: 4 }).notNull(),
  currentPrice: numeric("current_price", { precision: 18, scale: 4 }).notNull(),
  currency: text("currency").notNull().default("EUR"),
  /**
   * Where to fetch this instrument's price from, chosen once.
   *
   * A Stooq symbol including its market suffix — `sxr8.de`, not `sxr8`. The
   * suffix is the important half: the same ETF trades in Frankfurt in euros and
   * in London in pounds, and a symbol without one is read as Polish.
   *
   * Null means nobody has chosen, and the price stays whatever you last set by
   * hand. Automatic pricing is opt-in per position, because choosing the wrong
   * listing produces a plausible number in the wrong currency, which is the
   * hardest kind of error to notice.
   */
  quoteSymbol: text("quote_symbol"),
  notes: text("notes"),
  // ---- Asset allocation tags (classification only — never affect P&L math) ----
  // risk: low | medium | high | very_high
  // expectedReturn: conservative | moderate | aggressive
  // timeHorizon: short | medium | long
  // liquidity: high | low
  riskLevel: text("risk_level"),
  expectedReturn: text("expected_return"),
  timeHorizon: text("time_horizon"),
  liquidity: text("liquidity"),
  lastPriceUpdate: timestamp("last_price_update", { withTimezone: true }).defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const holdingSnapshots = pgTable("holding_snapshots", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  holdingId: text("holding_id")
    .notNull()
    .references(() => holdings.id, { onDelete: "cascade" }),
  timestamp: timestamp("timestamp", { withTimezone: true }).defaultNow().notNull(),
  price: numeric("price", { precision: 18, scale: 4 }).notNull(),
  value: numeric("value", { precision: 18, scale: 2 }).notNull(),
}, (t) => [index("holding_snapshots_user_id").on(t.userId)]);

// ---------- HoldingAllocation ----------
/**
 * The other half of "purpose": part of a POSITION counting towards a goal.
 *
 * Cash is allocated as a fixed amount (bucketAllocations); an investment is
 * allocated as a PERCENTAGE. Promising a fixed €1 500 of an ETF becomes a lie
 * the moment the price moves — either the goal silently changes size or the
 * remainder has to go somewhere. A share tracks the market honestly, and means
 * a goal can now go DOWN, which the UI reports instead of hiding.
 */
export const holdingAllocations = pgTable(
  "holding_allocations",
  {
  userId: ownedBy(),
    id: text("id").primaryKey().$defaultFn(() => createId()),
    holdingId: text("holding_id")
      .notNull()
      .references(() => holdings.id, { onDelete: "cascade" }),
    bucketId: text("bucket_id")
      .notNull()
      .references(() => buckets.id, { onDelete: "cascade" }),
    percent: numeric("percent", { precision: 5, scale: 2 }).notNull().default("0"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  // One share per position per goal; allocating twice edits, never stacks.
  (t) => [unique("holding_allocations_holding_bucket").on(t.holdingId, t.bucketId)]
);

export const holdingsRelations = relations(holdings, ({ one, many }) => ({
  snapshots: many(holdingSnapshots),
  account: one(accounts, {
    fields: [holdings.accountId],
    references: [accounts.id],
  }),
  // No playlist relation: a holding can be in several, listed in `playlistIds`.
}));

// ---------- Relations ----------
export const accountsRelations = relations(accounts, ({ many }) => ({
  transactions: many(transactions),
  bucketAllocations: many(bucketAllocations),
  interestPayments: many(interestPayments),
  snapshots: many(accountSnapshots),
}));

export const bucketsRelations = relations(buckets, ({ many }) => ({
  allocations: many(bucketAllocations),
}));

export const bucketAllocationsRelations = relations(bucketAllocations, ({ one }) => ({
  account: one(accounts, { fields: [bucketAllocations.accountId], references: [accounts.id] }),
  bucket: one(buckets, { fields: [bucketAllocations.bucketId], references: [buckets.id] }),
}));

export const transactionsRelations = relations(transactions, ({ one, many }) => ({
  account: one(accounts, { fields: [transactions.accountId], references: [accounts.id] }),
  category: one(categories, { fields: [transactions.categoryId], references: [categories.id] }),
  subcategory: one(subcategories, {
    fields: [transactions.subcategoryId],
    references: [subcategories.id],
  }),
  tags: many(transactionTags),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  subcategories: many(subcategories),
}));

// ================= Connector / Sync layer (V1.5) =================
// Generic on purpose: Bybit and IBKR must reuse these tables unchanged.

// ---------- AccountConnection ----------
// Links one of our Accounts to an external platform.
//
// Hyperliquid's read-only info API needs only a public wallet address, so
// there is nothing secret to store. `encryptedSecret` exists for platforms
// that do require credentials (Bybit, IBKR) — it must never hold plaintext,
// and no connector may ever write an API key into `externalId`.
export const accountConnections = pgTable("account_connections", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(), // "hyperliquid" | "bybit" | ...
  // Which regional entity of the platform, where one exists (Bybit split into
  // global and EEA under MiCA). Null means the platform's default.
  region: text("region"),
  externalId: text("external_id").notNull(), // public wallet address / account id
  label: text("label"),
  encryptedSecret: text("encrypted_secret"),
  /**
   * A third credential, for the venues that issue one.
   *
   * OKX and KuCoin hand out key + secret + passphrase, where the passphrase is
   * chosen when the key is created and is required on every signed request. It
   * is a credential like the secret and is encrypted like the secret — kept in
   * its own column rather than packed into `encryptedSecret` as JSON, because a
   * blob with structure hidden inside it is a thing nobody can query and
   * everybody has to remember to unpack.
   *
   * Null for the platforms that issue two parts, which is most of them.
   */
  encryptedPassphrase: text("encrypted_passphrase"),
  /**
   * A bank connection's link (Enable Banking): the session, encrypted like a
   * credential; the bank account chosen; the bank's name; when the consent
   * ends; and the day after which movements are imported — the last one the
   * account already had when it was linked, fixed then and never moved.
   */
  encryptedSession: text("encrypted_session"),
  bankAccountUid: text("bank_account_uid"),
  bankName: text("bank_name"),
  consentUntil: timestamp("consent_until", { withTimezone: true }),
  bankImportFrom: text("bank_import_from"),
  active: boolean("active").notNull().default(true),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastSyncStatus: text("last_sync_status"), // "ok" | "error"
  lastSyncError: text("last_sync_error"),
  // Breakdown from the last successful sync, so the UI can show where the
  // account total comes from instead of just a single opaque number.
  lastEquity: numeric("last_equity", { precision: 20, scale: 4 }),
  lastSpotValue: numeric("last_spot_value", { precision: 20, scale: 4 }),
  lastWithdrawable: numeric("last_withdrawable", { precision: 20, scale: 4 }),
  lastMarginUsed: numeric("last_margin_used", { precision: 20, scale: 4 }),
  /**
   * All-time realised profit and loss, as the platform reports it.
   *
   * Not computed here. Working it out from an order history needs a cost-basis
   * method (FIFO, average, and they disagree), and a number we derived would
   * quietly contradict the one the broker shows you. Where a platform states
   * it, we store what it says; where it doesn't, this stays null and the app
   * says so rather than showing a zero that looks like a fact.
   */
  lastRealizedPnl: numeric("last_realized_pnl", { precision: 20, scale: 4 }),
  /**
   * The currency this platform reports its figures in.
   *
   * Every consumer used to assume USD, because the first two connectors did.
   * Trading 212 reports in the account's own currency, so a €144.84 balance was
   * read as $144.84 and converted down to about €125 — a 15% error that looked
   * like a mistake in the totals rather than in the units.
   */
  reportingCurrency: text("reporting_currency"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Position (open position on an automated account) ----------
// NOTE ON DOUBLE COUNTING: a position's value is already inside the account's
// equity (accountValue), which sync writes to `accounts.balance`. Positions
// here are therefore DISPLAY ONLY and must never be summed into Net Worth.
// This is the opposite of manual `holdings`, where the balance is cash only
// and positions add on top.
export const positions = pgTable("positions", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  connectionId: text("connection_id")
    .notNull()
    .references(() => accountConnections.id, { onDelete: "cascade" }),
  accountId: text("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  coin: text("coin").notNull(),
  side: text("side").notNull(), // "long" | "short" (derived from signed size)
  size: numeric("size", { precision: 30, scale: 10 }).notNull(),
  entryPrice: numeric("entry_price", { precision: 20, scale: 8 }),
  markPrice: numeric("mark_price", { precision: 20, scale: 8 }),
  positionValue: numeric("position_value", { precision: 20, scale: 4 }),
  unrealizedPnl: numeric("unrealized_pnl", { precision: 20, scale: 4 }),
  returnOnEquity: numeric("return_on_equity", { precision: 12, scale: 6 }),
  leverage: numeric("leverage", { precision: 10, scale: 2 }),
  leverageType: text("leverage_type"), // "cross" | "isolated"
  liquidationPrice: numeric("liquidation_price", { precision: 20, scale: 8 }),
  marginUsed: numeric("margin_used", { precision: 20, scale: 4 }),
  cumFunding: numeric("cum_funding", { precision: 20, scale: 6 }),
  openedAt: timestamp("opened_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const positionSnapshots = pgTable("position_snapshots", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  connectionId: text("connection_id")
    .notNull()
    .references(() => accountConnections.id, { onDelete: "cascade" }),
  coin: text("coin").notNull(),
  timestamp: timestamp("timestamp", { withTimezone: true }).defaultNow().notNull(),
  markPrice: numeric("mark_price", { precision: 20, scale: 8 }),
  positionValue: numeric("position_value", { precision: 20, scale: 4 }),
  unrealizedPnl: numeric("unrealized_pnl", { precision: 20, scale: 4 }),
}, (t) => [index("position_snapshots_user_id").on(t.userId)]);

// ---------- SyncLog ----------
export const syncLogs = pgTable("sync_logs", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  connectionId: text("connection_id")
    .notNull()
    .references(() => accountConnections.id, { onDelete: "cascade" }),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  status: text("status").notNull(), // "ok" | "error"
  positionsFound: numeric("positions_found", { precision: 6, scale: 0 }),
  equity: numeric("equity", { precision: 20, scale: 4 }),
  message: text("message"),
  trigger: text("trigger"), // "manual" | "scheduled"
}, (t) => [index("sync_logs_user_id").on(t.userId)]);

export const accountConnectionsRelations = relations(accountConnections, ({ one, many }) => ({
  account: one(accounts, {
    fields: [accountConnections.accountId],
    references: [accounts.id],
  }),
  positions: many(positions),
  logs: many(syncLogs),
}));

export const positionsRelations = relations(positions, ({ one }) => ({
  connection: one(accountConnections, {
    fields: [positions.connectionId],
    references: [accountConnections.id],
  }),
}));

// ---------- PlatformBalance (spot / non-margin holdings on a connection) ----------
// Separate pool from the perps margin account, so these ARE added to equity to
// get the account total — unlike `positions`, whose value is already inside it.
export const platformBalances = pgTable("platform_balances", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  connectionId: text("connection_id")
    .notNull()
    .references(() => accountConnections.id, { onDelete: "cascade" }),
  coin: text("coin").notNull(),
  total: numeric("total", { precision: 30, scale: 10 }).notNull(),
  hold: numeric("hold", { precision: 30, scale: 10 }),
  price: numeric("price", { precision: 20, scale: 8 }),
  usdValue: numeric("usd_value", { precision: 20, scale: 4 }),
  // What the venue says the holding cost, in the platform's reporting currency.
  // Null means it doesn't say — never zero, because a zero cost would report
  // the whole balance as profit, and a missing cost used to report "+0,00 €"
  // P&L, which claims the holding is exactly flat.
  costBasis: numeric("cost_basis", { precision: 20, scale: 4 }),
  // False when this balance is already inside the account's equity (Bybit
  // unified). Only rows marked true are added to Portfolio Value — otherwise
  // the same money would land in Net Worth twice.
  countsInPortfolio: boolean("counts_in_portfolio").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- ExchangeRate ----------
// One row per quote currency, rate expressed per 1 unit of the base (EUR).
// Refreshed automatically; `manual` marks a rate the user pinned by hand so a
// later automatic refresh doesn't silently overwrite their choice.
// Each person's own: a rate pinned by hand (`manual`) is a choice about their
// money, and a shared table would pin it for everyone.
export const exchangeRates = pgTable("exchange_rates", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  base: text("base").notNull().default("EUR"),
  quote: text("quote").notNull(),
  rate: numeric("rate", { precision: 20, scale: 10 }).notNull(),
  manual: boolean("manual").notNull().default(false),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
  source: text("source"),
}, (t) => [unique("exchange_rates_user_quote").on(t.userId, t.quote)]);

// ---------- PositionMeta ----------
// Manual tags on an automatically-synced position.
//
// Sync fully replaces the `positions` rows, so tags cannot live there or every
// refresh would wipe them. Keyed by connection + coin, which is stable across
// syncs, honouring PRODUCT_VISION §10: automatic sync never deletes manual
// metadata attached to a position.
export const positionMeta = pgTable(
  "position_meta",
  {
  userId: ownedBy(),
    connectionId: text("connection_id")
      .notNull()
      .references(() => accountConnections.id, { onDelete: "cascade" }),
    coin: text("coin").notNull(),
    riskLevel: text("risk_level"),
    expectedReturn: text("expected_return"),
    timeHorizon: text("time_horizon"),
    liquidity: text("liquidity"),
    // Filled in from what the platform says the instrument is.
    assetType: text("asset_type"),
    // Cash and stablecoins have no P&L — their price doesn't move — but they
    // can pay interest, and that is the only return they have. Yours to set;
    // the platform doesn't tell us.
    apr: numeric("apr", { precision: 6, scale: 3 }),
    // True while the value above came from the connector. A sync may replace
    // its own guess; the moment you choose one this goes false and syncing
    // leaves it alone forever.
    assetTypeAuto: boolean("asset_type_auto").notNull().default(false),
    /** Replaced by `playlistIds`; still read by the version published before it. Dropped once that is gone. */
    legacyPlaylistId: text("playlist_id").references(() => playlists.id, { onDelete: "set null" }),
    /**
     * Every playlist this is in: one position can belong to several, and each
     * playlist counts all of it. Ids only, so deleting a playlist removes it
     * here (`deletePlaylist`) — an array element has no foreign key.
     */
    playlistIds: text("playlist_ids").array().notNull().default(sql`'{}'::text[]`),
    notes: text("notes"),
    /**
     * What you say the spot balance of this coin actually cost, per unit.
     *
     * A venue's average entry is not always the one you mean: coins moved in
     * from elsewhere arrive with the venue's own basis, a rebuilt position
     * carries whatever the statement said, and some venues exclude fees. This
     * lives here, beside the tags, because `positions` and `platform_balances`
     * are replaced wholesale on every sync and anything written there is gone
     * by the next one.
     *
     * In the same currency the venue quotes the instrument in, which is the
     * number you see on its own screen. Null means "use theirs".
     */
    entryPriceOverride: numeric("entry_price_override", { precision: 20, scale: 8 }),
    /**
     * The same, for an open position on this coin — kept apart from the spot
     * balance's because one connection can hold both, and they did not cost
     * the same.
     *
     * They shared one field until they collided: HYPE held on Hyperliquid spot
     * had its entry set to 32.21, and a 10x HYPE long opened later at 82.47 on
     * the same connection picked it up. Its P&L was recomputed from 32.21 and
     * read +109.83 USD where the venue said +19.36.
     */
    positionEntryPriceOverride: numeric("position_entry_price_override", { precision: 20, scale: 8 }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.connectionId, t.coin] })]
);

// ---------- AppSettings ----------
// Single-row key/value store for app-wide preferences (base currency, …).
// Kept as rows rather than columns so adding a preference needs no migration.
export const appSettings = pgTable("app_settings", {
  userId: ownedBy(),
  key: text("key").notNull(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.key] })]);

// ---------- Subscription ----------
/**
 * Money that leaves every period whether you do anything or not.
 *
 * Deliberately NOT transactions. A subscription is a *commitment*: it says what
 * will be charged, not what has been. The charges themselves arrive as normal
 * transactions from a CSV import or by hand, and are counted there. Nothing in
 * this table is ever added to Net Worth or to spending totals — otherwise every
 * Netflix charge would land twice, once as the transaction and once as the
 * subscription.
 */
export const subscriptions = pgTable("subscriptions", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("EUR"),
  // One-off and finite bills share the subscription schedule and charge keys.
  isBill: boolean("is_bill").notNull().default(false),
  // "monthly" | "yearly" | "weekly" | "quarterly" | "once" (bills only)
  cadence: text("cadence").notNull().default("monthly"),
  occurrences: integer("occurrences"),
  endsOn: text("ends_on"),
  // Which account it is charged to, if known. Null = not tracked.
  accountId: text("account_id").references(() => accounts.id, { onDelete: "set null" }),
  categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
  // Anchor date for working out the next charge. Null = unknown, so the app
  // shows the cost but says nothing about when.
  nextChargeAt: timestamp("next_charge_at", { withTimezone: true }),
  // Cancelled subscriptions are kept, not deleted: what you used to pay is the
  // most useful evidence that cancelling worked.
  active: boolean("active").notNull().default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * One charge of a subscription that has been dealt with.
 *
 * On the day a subscription is due the app proposes the expense; it never
 * records it by itself. Each proposal ends here as `recorded` (the expense was
 * created from it), `matched` (an expense already in the ledger — imported or
 * typed — was this charge) or `skipped`. The unique pair is what stops a
 * double tap, a second device or a reload from recording one charge twice.
 */
export const subscriptionCharges = pgTable(
  "subscription_charges",
  {
  userId: ownedBy(),
    id: text("id").primaryKey().$defaultFn(() => createId()),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => subscriptions.id, { onDelete: "cascade" }),
    // The calendar day the charge fell due, YYYY-MM-DD.
    dueOn: text("due_on").notNull(),
    // "recorded" | "automatic" (recorded by itself) | "matched" | "skipped" | "bill"
    status: text("status").notNull(),
    // Agreed amount for this instalment once it has been acted on.
    billAmount: numeric("bill_amount", { precision: 18, scale: 2 }),
    transactionId: text("transaction_id").references(() => transactions.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique("subscription_charges_subscription_due").on(t.subscriptionId, t.dueOn)]
);

// One due charge can be settled by several distinct expenses.
export const billPayments = pgTable("bill_payments", {
  userId: ownedBy(),
  chargeId: text("charge_id").notNull().references(() => subscriptionCharges.id, { onDelete: "cascade" }),
  transactionId: text("transaction_id").primaryKey().references(() => transactions.id, { onDelete: "cascade" }),
}, t => [
  index("bill_payments_charge_idx").on(t.chargeId),
  pgPolicy("own_rows", { for: "all", to: "public", using: sql`${t.userId} = current_setting('app.user_id', true)`, withCheck: sql`${t.userId} = current_setting('app.user_id', true)` }),
]).enableRLS();

/**
 * Which bank movement each entry came from, so reading the bank again never
 * records one twice (F38). Written only by an import a person confirmed.
 *
 * `bankAccount` and `reference` are digests: enough to recognise the same
 * movement, and neither an account number nor anything that gives access.
 *
 * A link outlives its entry on purpose. With `transactionId` null it remembers
 * that the entry was removed here, so the next import asks instead of quietly
 * bringing it back.
 */
export const bankMovementLinks = pgTable("bank_movement_links", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  /** Provider, institution and account at the bank, as one digest. */
  bankAccount: text("bank_account").notNull(),
  reference: text("reference").notNull(),
  // What the bank said then: the same reference with another figure is a conflict.
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  currency: text("currency").notNull(),
  accountId: text("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  transactionId: text("transaction_id").references(() => transactions.id, { onDelete: "set null" }),
  importId: text("import_id").references(() => imports.id, { onDelete: "set null" }),
  /** Digest of the entry as the import wrote it; null when it was already here. */
  writtenAs: text("written_as"),
  /** The person said to leave this movement out. Without it, a missing entry means it was removed here. */
  ignored: boolean("ignored").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  unique("bank_movement_links_reference").on(t.userId, t.bankAccount, t.reference),
  unique("bank_movement_links_transaction").on(t.userId, t.transactionId),
  index("bank_movement_links_import").on(t.importId),
  pgPolicy("own_rows", { for: "all", to: "public", using: sql`${t.userId} = current_setting('app.user_id', true)`, withCheck: sql`${t.userId} = current_setting('app.user_id', true)` }),
]).enableRLS();

/**
 * What a hosted copy keeps for the banks, sealed: authorisations ("kept") and
 * connections being made ("attempt"), which a server without a disk or a memory
 * of its own cannot hold anywhere else (F38, `actions/bankingVault.ts`).
 *
 * The key that opens a row is derived from the provider's, which is never in
 * the database, so a copy of the database reads no bank. Not in the personal
 * backup, for the same reason as `bank_connections`.
 */
export const bankSealed = pgTable("bank_sealed", {
  userId: ownedBy(),
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  /** Digest of what the bank must bring back; null once the answer was taken. */
  state: text("state"),
  sealed: text("sealed").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  index("bank_sealed_owner").on(t.userId, t.kind),
  pgPolicy("own_rows", { for: "all", to: "public", using: sql`${t.userId} = current_setting('app.user_id', true)`, withCheck: sql`${t.userId} = current_setting('app.user_id', true)` }),
]).enableRLS();

/**
 * One account at a bank that is read whenever the app is opened (F38).
 *
 * Not in the personal backup: this is access, not history. Restoring one leaves
 * nobody connected, and the bank has to be asked again.
 *
 * `consent` only names what is sealed: a file on the computer that connected,
 * or a row of `bank_sealed` on a hosted copy (`actions/bankingVault.ts`). It is not the bank's own name for the session,
 * and whoever has this table alone can read nothing at the bank.
 */
export const bankConnections = pgTable("bank_connections", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  /** One authorisation can cover several accounts, so several rows can share it. */
  consent: text("consent").notNull(),
  validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
  institution: text("institution").notNull(),
  /** The same digest as in `bank_movement_links`. */
  bankAccount: text("bank_account").notNull(),
  /** Last characters of the account number, to tell two accounts apart on screen. */
  ending: text("ending").notNull().default(""),
  accountId: text("account_id").notNull().references(() => accounts.id, { onDelete: "cascade" }),
  /** First day to record, chosen once. Days are text, YYYY-MM-DD, as the bank counts them. */
  startsOn: text("starts_on").notNull(),
  /** Last day of the last reading that arrived whole. A failure never moves it. */
  readThrough: text("read_through").notNull(),
  waiting: integer("waiting").notNull().default(0),
  /** Day of the oldest movement still to decide, so later readings keep reaching it. */
  waitingFrom: text("waiting_from"),
  /** The person asked for the balance here to follow the bank's. */
  keepBalance: boolean("keep_balance").notNull().default(false),
  /** What the bank said it holds, in the last whole reading; null when it did not say. */
  bankBalance: numeric("bank_balance", { precision: 18, scale: 2 }),
  /** When it last worked, and when it was last tried. */
  lastReadAt: timestamp("last_read_at", { withTimezone: true }),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  /** Readings made alone on `attemptDay`; banks limit them. */
  attemptDay: text("attempt_day"),
  attempts: integer("attempts").notNull().default(0),
  /** Why the last attempt gave nothing; null when it worked. */
  problem: text("problem"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  unique("bank_connections_bank_account").on(t.userId, t.bankAccount),
  unique("bank_connections_account").on(t.userId, t.accountId),
  pgPolicy("own_rows", { for: "all", to: "public", using: sql`${t.userId} = current_setting('app.user_id', true)`, withCheck: sql`${t.userId} = current_setting('app.user_id', true)` }),
]).enableRLS();

/**
 * What a stock or fund is exposed to, as the data source reports it: sector and
 * country for a company, sector weights for a fund (see lib/portfolio/exposure).
 *
 * Keyed by what was asked for (the Yahoo listing worked out from the position),
 * so a lookup that found nothing is remembered too and not repeated on every
 * visit. Reference data about a listing, never about your money.
 */
export const assetProfiles = pgTable("asset_profiles", {
  // The listing asked about, such as "SAP.DE".
  lookup: text("lookup").primaryKey(),
  // The listing the answer is for; null when nothing was found.
  symbol: text("symbol"),
  name: text("name"),
  quoteType: text("quote_type"),
  sector: text("sector"),
  // The industry inside that sector ("semiconductors"), which is the level
  // the question "how much of my technology is chips" is asked at.
  industry: text("industry"),
  country: text("country"),
  // JSON: { sectorKey: weight 0–1 } for a fund.
  sectorWeights: text("sector_weights"),
  // JSON: [{ symbol, name, weight 0–1 }] — a fund's largest holdings, as
  // reported (usually ten). "[]" when the fund reports none; null when not read yet.
  topHoldings: text("top_holdings"),
  // JSON: { shares, bonds, cash, other } as fractions of the fund — its own
  // split of what it holds, which is what puts a bond fund under bonds instead
  // of under Unclassified. Null when the listing reports none.
  assetAllocation: text("asset_allocation"),
  // A fund's yearly cost (TER) as a fraction: 0.002 is 0.20%. Null when not reported.
  expenseRatio: numeric("expense_ratio", { precision: 10, scale: 6 }),
  // A company's announced dividend dates, YYYY-MM-DD, as last read. Past ones
  // are kept but not shown as upcoming (see lib/portfolio/dividendCalendar).
  exDividendDate: text("ex_dividend_date"),
  dividendDate: text("dividend_date"),
  // Which reading of the profile this is; a lower one is read again for what
  // later versions keep (see PROFILE_VERSION in actions/exposure.ts).
  version: integer("version").notNull().default(1),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Fund holdings ----------
/**
 * Everything a fund holds, as its manager publishes it.
 *
 * The price source names a fund's ten largest positions, which is 19% of an
 * S&P 500 tracker and almost nothing of a small-cap one. BlackRock publishes
 * the whole list daily; `lib/funds/ishares.ts` reads it. Keyed by the same
 * lookup as `asset_profiles`, so the two describe one fund.
 *
 * Reference data about a fund, never about your money — what you hold of it
 * is not here. Not in backups for the same reason profiles are not: it is
 * re-read on a button.
 */
export const fundHoldings = pgTable("fund_holdings", {
  lookup: text("lookup").primaryKey(),
  // The fund this is, as identified when the file was fetched.
  isin: text("isin"),
  fundName: text("fund_name"),
  // Who published it, so a second provider can be added without guessing
  // which shape the rows are in.
  source: text("source").notNull(),
  // The day the manager states the file is for, YYYY-MM-DD. Null when the
  // file names none — never today's date, which would claim it is current.
  asOf: text("as_of"),
  // JSON: [{ ticker, exchange, symbol, name, sector, kind, weight, country }],
  // weights 0–1.
  rows: text("rows").notNull(),
  rowCount: integer("row_count").notNull(),
  // Which reading this is; a lower one is read again for what later versions
  // keep (see FILE_VERSION in actions/exposure.ts). 1 had no listing worked
  // out per company, so nothing could be asked about their prices.
  version: integer("version").notNull().default(1),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Company moves ----------
/**
 * How a company's own share price has moved, as the price source states it.
 *
 * Deliberately **not** your gain. What a fund's slice of NVIDIA cost you is
 * not knowable — you bought the fund, not the company, and the fund has been
 * buying and selling it all along. The company's own move over a year is a
 * different claim, it is a fact the source publishes, and the screen says
 * which of the two it is showing.
 *
 * Keyed by the listing (`NVDA`, `VNA.DE`). Reference data about a company,
 * never about your money.
 */
export const companyMoves = pgTable("company_moves", {
  symbol: text("symbol").primaryKey(),
  name: text("name"),
  // JSON: { m1, m3, m6, y1, y3, y5 } in percent, from one weekly series —
  // see lib/funds/priceMoves.ts. A window the listing is younger than is
  // absent, never 0, which would claim a price that has not moved.
  changes: text("changes"),
  // The weekly closes themselves, JSON [[seconds, close], …]: what makes
  // "since you bought" answerable for any date without asking again.
  series: text("series"),
  // What the price is quoted in, kept so a change is never read as money.
  currency: text("currency"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Asset logos ----------
/**
 * The mark drawn beside a company, a fund or a coin.
 *
 * Decoration, and the only table here that is: nothing in it is counted,
 * converted or totalled, and a screen missing every row of it shows the same
 * figures it always showed.
 *
 * Keyed by the listing, as `company_moves` is, because a name is spelled a
 * dozen ways and matching on one would eventually draw Apple's mark beside
 * somebody else's row. The image itself is stored — not the address it came
 * from — so that opening a page never tells a logo service what the reader
 * holds. A null image is an answer too: it records that the source was asked
 * and has no mark, so it is not asked again tomorrow.
 */
export const assetLogos = pgTable("asset_logos", {
  symbol: text("symbol").primaryKey(),
  // A data URI ready for an <img src>, or null where there is no mark.
  image: text("image"),
  bytes: integer("bytes"),
  // Which service answered, stored so a screen can say where marks come from.
  source: text("source"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Expected money ----------
/**
 * Money that is coming but has not arrived.
 *
 * A salary due on the 25th, a tax refund, a friend paying you back, a
 * withdrawal still in flight. Sporadic or recurring — the difference is only
 * the cadence, so both live here rather than in two tables that would answer
 * the same question differently.
 *
 * **Nothing here is ever added to Net Worth, to any account balance, or to any
 * income total.** It has not arrived; it is not yours. The whole value of the
 * feature is saying "1 240 EUR is coming" *beside* the total rather than
 * inside it — a figure that inflates what you have is worse than no figure,
 * because it is acted on. `src/lib/accounting/expected.ts` states the rule and
 * a test enforces it against `getNetWorth`.
 *
 * When it lands it becomes an ordinary transaction, counted there and only
 * there. `settledAt` records that it did, so a one-off leaves evidence instead
 * of vanishing.
 *
 * Deliberately not `subscriptions`, which is the same machinery pointed the
 * other way: that table is what you pay, and its screens, totals and wording
 * all say so. One table for both would make "monthly cost" ambiguous.
 */
export const expectedMoney = pgTable("expected_money", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  currency: text("currency").notNull().default("EUR"),
  /** "once" | "weekly" | "monthly" | "quarterly" | "yearly". */
  arrival: text("arrival").notNull().default("once"),
  /**
   * When it is expected. Null means "no date given", which is honest for a
   * debt someone owes with no agreed day — the amount still counts as coming,
   * and nothing pretends to know when.
   */
  expectedAt: timestamp("expected_at", { withTimezone: true }),
  /** Where it will land, when that is known. Null = not decided. */
  accountId: text("account_id").references(() => accounts.id, { onDelete: "set null" }),
  categoryId: text("category_id").references(() => categories.id, { onDelete: "set null" }),
  /**
   * When it actually arrived, for a one-off.
   *
   * Kept rather than deleted: what you were owed and when it came is the
   * evidence that it did. A recurring one is stopped with `active` instead,
   * because there is no single arrival to record.
   */
  settledAt: timestamp("settled_at", { withTimezone: true }),
  active: boolean("active").notNull().default(true),
  notes: text("notes"),
  /** How much of the current one has arrived so far. Still coming is `remainingOf`. */
  received: numeric("received", { precision: 18, scale: 2 }).notNull().default("0"),
  /** Added to a recurring one for its current arrival only. A one-off's `amount` simply grows. */
  extra: numeric("extra", { precision: 18, scale: 2 }).notNull().default("0"),
  /**
   * The arrival being tracked when the schedule alone cannot say which: the one
   * after an arrival closed this one early, or a date held because part of it is
   * still owed. Null means the schedule decides. See `nextArrival`.
   */
  nextAt: timestamp("next_at", { withTimezone: true }),
  /** Null for existing open-ended plans, otherwise includes the current instalment. */
  occurrencesRemaining: integer("occurrences_remaining"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Each time money that was expected actually came.
 *
 * The evidence that it did, and what makes a mistake undoable. `transactionId`
 * is the income it became when it was put on an account; it stays null when the
 * money was already recorded some other way, and then no balance moved.
 */
export const expectedArrivals = pgTable("expected_arrivals", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  expectedId: text("expected_id").notNull().references(() => expectedMoney.id, { onDelete: "cascade" }),
  /** In the expected money's own currency, whatever the account it landed in uses. */
  amount: numeric("amount", { precision: 18, scale: 2 }).notNull(),
  currency: text("currency").notNull(),
  arrivedAt: timestamp("arrived_at", { withTimezone: true }).notNull(),
  accountId: text("account_id").references(() => accounts.id, { onDelete: "set null" }),
  transactionId: text("transaction_id").references(() => transactions.id, { onDelete: "set null" }),
  /** JSON of how the expected money stood before this arrival closed it, so undoing restores it exactly. */
  closed: text("closed"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Budget ----------
/**
 * A monthly spending limit for one expense category.
 *
 * NOT a bucket. A bucket is money physically set aside inside an account; a
 * budget is a limit on what you intend to spend and moves no money at all.
 * Conflating them would be the sixth double-counting bug in this project, so
 * budgets touch no balance and appear in no total.
 *
 * One row per category per month, so changing December's limit doesn't rewrite
 * what November was judged against.
 */
export const budgets = pgTable("budgets", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  // Yours to name. The first version hardcoded one budget per category per
  // month, which can express "€400 for food" and nothing else — not "€150 a
  // week for going out" across three categories, nor "€600 a year for
  // insurance". Both are budgets people actually keep.
  name: text("name").notNull(),
  // "weekly" | "monthly" | "quarterly" | "yearly"
  period: text("period").notNull().default("monthly"),
  limitAmount: numeric("limit_amount", { precision: 18, scale: 2 }).notNull(),
  // The cycle runs from this date, not from the 1st. A weekly budget started
  // on a Wednesday should run Wednesday to Wednesday.
  anchorDate: timestamp("anchor_date", { withTimezone: true }).defaultNow().notNull(),
  // Unspent budget carries into the next period — and so does overspend.
  rollover: boolean("rollover").notNull().default(false),
  active: boolean("active").notNull().default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Which categories a budget watches. Many-to-many on purpose. */
export const budgetCategories = pgTable(
  "budget_categories",
  {
  userId: ownedBy(),
    budgetId: text("budget_id")
      .notNull()
      .references(() => budgets.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.budgetId, t.categoryId] })]
);

// =================== Knowledge Library ===================
/**
 * One table for books, videos, podcasts and courses.
 *
 * The alternative — a table per medium — duplicates the taxonomy four times
 * and makes "everything I have on Stoicism" a four-way union. A podcast
 * episode and a university lecture course are the same kind of thing here:
 * something to learn from, with a creator, a level and a progress.
 *
 * Nothing about money lives in this file's neighbourhood; the library never
 * touches an account, a balance or Net Worth.
 */
export const learningResources = pgTable("learning_resources", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  // "BOOK" | "VIDEO" | "PODCAST" | "COURSE"
  type: text("type").notNull(),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  /**
   * Whoever made it: author, YouTube channel, podcast host, professor,
   * university. Deliberately one free-text field — a role system would earn
   * its complexity only once you needed to ask "everything by this person
   * across media", and you don't yet.
   */
  creator: text("creator").notNull(),
  description: text("description").notNull().default(""),
  whyLearn: text("why_learn"),
  lessons: text("lessons"),
  externalUrl: text("external_url"),
  imageUrl: text("image_url"),
  // "BEGINNER" | "INTERMEDIATE" | "ADVANCED"
  level: text("level").notNull().default("BEGINNER"),
  perspective: text("perspective"),
  language: text("language"),
  publicationYear: numeric("publication_year", { precision: 4, scale: 0 }),
  // "SAVED" | "IN_PROGRESS" | "COMPLETED" | "ABANDONED"
  status: text("status").notNull().default("SAVED"),
  progress: numeric("progress", { precision: 10, scale: 2 }).notNull().default("0"),
  totalUnits: numeric("total_units", { precision: 10, scale: 2 }),
  // "PAGES" | "MINUTES" | "LESSONS" | "PERCENTAGE" — pages and minutes are
  // never added together, which is why the unit is stored per resource.
  progressUnit: text("progress_unit").notNull().default("PERCENTAGE"),
  personalRating: numeric("personal_rating", { precision: 2, scale: 0 }),
  notes: text("notes"),
  featured: boolean("featured").notNull().default(false),
  /**
   * Yours. Nothing else in the app may set this.
   *
   * Separate from `featured` (a shelf the app arranges) and from
   * `editorialRank` (a claim the app makes) precisely so the three can
   * disagree: the app can call a book the greatest ever written and you can
   * still not have starred it. The seed never sets it.
   */
  favourite: boolean("favourite").notNull().default(false),
  /** When you starred it, so the list can be ordered by most recent. */
  favouritedAt: timestamp("favourited_at", { withTimezone: true }),
  /**
   * Editorial standing, as opposed to what you personally thought of it.
   *
   * Rank 1 is a claim the application makes, held by one resource and no other
   * — the unique constraint is the enforcement, not a convention (Postgres
   * doesn't compare NULLs, so everything unranked coexists happily). Keeping
   * this separate from `personalRating` is the whole point: an editorial
   * position must never be implemented as a fake five stars.
   */
  editorialRank: numeric("editorial_rank", { precision: 4, scale: 0 }),
  /** Eligible for the hero slot at the top of the library. */
  heroFeatured: boolean("hero_featured").notNull().default(false),
  /**
   * The badge text, stored rather than derived.
   *
   * The alternative — `if (title === "The Holy Bible")` — would break on a
   * rename, on a translation of the interface, and on a second edition, and it
   * would hide an editorial decision inside a string comparison.
   */
  specialBadge: text("special_badge"),
  specialDescription: text("special_description"),
  archived: boolean("archived").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique("learning_resources_user_slug").on(t.userId, t.slug),
  unique("learning_resources_user_editorial_rank").on(t.userId, t.editorialRank),
]);

/**
 * Fields only some media have.
 *
 * Kept in a side table so the main row doesn't carry a dozen columns that are
 * null for three types out of four. A podcast has no ISBN and no page count,
 * and a schema that pretends otherwise invites a UI that shows them.
 */
export const learningResourceMeta = pgTable("learning_resource_meta", {
  userId: ownedBy(),
  resourceId: text("resource_id")
    .primaryKey()
    .references(() => learningResources.id, { onDelete: "cascade" }),
  // BOOK
  isbn13: text("isbn13"),
  pageCount: numeric("page_count", { precision: 6, scale: 0 }),
  coverUrl: text("cover_url"),
  // Affiliate links carry a different rel than ordinary ones; see
  // src/lib/library/links.ts.
  affiliateUrl: text("affiliate_url"),
  translator: text("translator"),
  /**
   * Which edition you actually hold.
   *
   * A work and a copy of it aren't the same thing: two Bibles can differ in
   * translation, canon, publisher, page count and ISBN while being the same
   * entry in the library. These fields describe your copy, so the library
   * doesn't need one row per translation.
   */
  translation: text("translation"),
  edition: text("edition"),
  publisher: text("publisher"),
  // VIDEO / PODCAST / COURSE
  platform: text("platform"),
  /**
   * Where to actually watch it, when that differs from the home page.
   *
   * A university course has two useful links: the site with the syllabus,
   * readings and transcripts, and the video playlist. `externalUrl` keeps the
   * site; this holds the playlist, so neither has to be thrown away.
   */
  videoUrl: text("video_url"),
  durationMinutes: numeric("duration_minutes", { precision: 8, scale: 0 }),
  channelName: text("channel_name"),
  hostName: text("host_name"),
  guestName: text("guest_name"),
  // COURSE
  institution: text("institution"),
  instructor: text("instructor"),
  lessonCount: numeric("lesson_count", { precision: 6, scale: 0 }),
  completedLessons: numeric("completed_lessons", { precision: 6, scale: 0 }),
  estimatedHours: numeric("estimated_hours", { precision: 6, scale: 1 }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/** One taxonomy for every medium. Philosophy holds books and lectures alike. */
export const resourceCategories = pgTable("resource_categories", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  sortOrder: numeric("sort_order", { precision: 4, scale: 0 }).notNull().default("0"),
}, (t) => [unique("resource_categories_user_slug").on(t.userId, t.slug)]);

/** A subtag belongs to one category: "Stoicism" only makes sense under Philosophy. */
export const resourceSubtags = pgTable(
  "resource_subtags",
  {
  userId: ownedBy(),
    id: text("id").primaryKey().$defaultFn(() => createId()),
    categoryId: text("category_id")
      .notNull()
      .references(() => resourceCategories.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
  },
  (t) => [unique("resource_subtags_category_slug").on(t.categoryId, t.slug)]
);

export const learningResourceCategories = pgTable(
  "learning_resource_categories",
  {
  userId: ownedBy(),
    resourceId: text("resource_id")
      .notNull()
      .references(() => learningResources.id, { onDelete: "cascade" }),
    categoryId: text("category_id")
      .notNull()
      .references(() => resourceCategories.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.resourceId, t.categoryId] })]
);

export const learningResourceSubtags = pgTable(
  "learning_resource_subtags",
  {
  userId: ownedBy(),
    resourceId: text("resource_id")
      .notNull()
      .references(() => learningResources.id, { onDelete: "cascade" }),
    subtagId: text("subtag_id")
      .notNull()
      .references(() => resourceSubtags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.resourceId, t.subtagId] })]
);

// ---------- SavedView ----------
/**
 * A named filter/group/sort combination for the investments analysis.
 *
 * Stored as an opaque JSON string on purpose: the analysis controls change
 * often, and a schema that mirrors them would need a migration every time. An
 * unreadable or outdated view is discarded when loaded rather than crashing.
 */
export const savedViews = pgTable("saved_views", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
  // Which screen it belongs to, e.g. "investments-analysis".
  scope: text("scope").notNull(),
  config: text("config").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Dividends, interest and other distributions actually received.
 *
 * Only what was paid. The platforms report history; none of them publishes a
 * forward calendar, so nothing here is a prediction — anything the app says
 * about a *future* payment is inferred from these rows and labelled as such.
 *
 * `reference` is the platform's own id for the payment and is what makes
 * re-syncing safe: the same dividend arriving twice is the same row.
 */
export const dividendPayments = pgTable(
  "dividend_payments",
  {
  userId: ownedBy(),
    id: text("id").primaryKey().$defaultFn(() => createId()),
    connectionId: text("connection_id")
      .notNull()
      .references(() => accountConnections.id, { onDelete: "cascade" }),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    /** The platform's ticker, matching positions.coin. */
    ticker: text("ticker").notNull(),
    instrumentName: text("instrument_name"),
    isin: text("isin"),
    paidOn: timestamp("paid_on", { withTimezone: true }).notNull(),
    quantity: numeric("quantity", { precision: 30, scale: 10 }),
    /** Gross per share, in the instrument's currency — not the account's. */
    grossPerShare: numeric("gross_per_share", { precision: 20, scale: 8 }),
    /** What actually landed, in the account's currency. */
    amount: numeric("amount", { precision: 20, scale: 4 }).notNull(),
    currency: text("currency").notNull().default("EUR"),
    /**
     * The platform's own word: ORDINARY, INTEREST, CAPITAL_GAINS and so on.
     * Kept raw. Interest on cash and a dividend on a share are both income but
     * they are not the same thing, and only the source can tell them apart.
     */
    type: text("type"),
    /** The platform's payment id, for deduplication. */
    reference: text("reference"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("dividend_payments_user_id").on(t.userId), unique("dividend_payments_connection_reference").on(t.connectionId, t.reference)]
);

/**
 * A broker statement, stored line by line.
 *
 * Kept verbatim rather than distilled on import. A statement is the only place
 * that says how much money you *added* — and a balance that rose because you
 * deposited is not a balance that rose because you did well. Distilling it into
 * totals at import time throws away the ability to ask a question you hadn't
 * thought of yet.
 *
 * `naturalKey` is what stops the same payment being counted twice when it
 * arrives both from a sync and from a file you import later.
 */
export const brokerEvents = pgTable(
  "broker_events",
  {
  userId: ownedBy(),
    id: text("id").primaryKey().$defaultFn(() => createId()),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    date: timestamp("date", { withTimezone: true }).notNull(),
    /** BUY | SELL | DIVIDEND | INTEREST | DEPOSIT | WITHDRAWAL | FEE */
    kind: text("kind").notNull(),
    /** The statement's own short symbol, e.g. "IGLA". */
    symbol: text("symbol"),
    /**
     * The instrument's ISIN, validated on import.
     *
     * This is what holdings are rebuilt on. A symbol is ambiguous across
     * exchanges and countries; an ISIN isn't, which matters for a broker like
     * Trade Republic where the statement is the only record of what is held.
     */
    isin: text("isin"),
    /** The platform ticker it was matched to, when a unique match existed. */
    ticker: text("ticker"),
    quantity: numeric("quantity", { precision: 30, scale: 10 }),
    price: numeric("price", { precision: 20, scale: 8 }),
    /** Signed: negative when money left the account. */
    amount: numeric("amount", { precision: 20, scale: 4 }).notNull(),
    fees: numeric("fees", { precision: 20, scale: 4 }),
    currency: text("currency").notNull().default("EUR"),
    description: text("description"),
    externalId: text("external_id"),
    naturalKey: text("natural_key").notNull(),
    importedAt: timestamp("imported_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("broker_events_user_id").on(t.userId), unique("broker_events_account_natural_key").on(t.accountId, t.naturalKey)]
);

/**
 * Every movement on an investment account: trades, dividends, fees, transfers.
 *
 * The one table that answers "what did I actually do", which nothing else here
 * can. `positions` and `platform_balances` are replaced wholesale on every sync
 * and describe only the present; `holdings` describes what is held, not how it
 * got there. A trade you closed used to leave no trace anywhere in the app.
 *
 * Two sources feed it and both must be able to:
 *
 * - **Imports.** A CSV from a broker with no API, undone as a unit via
 *   `importId`.
 * - **Connectors.** Hyperliquid reports every fill, and those arrive with no
 *   import behind them — which is why `importId` is nullable here and was not
 *   in the migration that never ran. `connectionId` says which connector
 *   brought a row so removing the connection takes its history with it.
 *
 * Deduplication is the unique constraint on (account, fingerprint), and
 * `investmentActivityFingerprint` prefers the venue's own id where there is
 * one. Re-syncing the same fills is therefore a no-op rather than a duplicate.
 */
export const investmentActivities = pgTable(
  "investment_activities",
  {
  userId: ownedBy(),
    id: text("id").primaryKey().$defaultFn(() => createId()),
    accountId: text("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    // Null for anything a connector brought in: there is no file to undo.
    importId: text("import_id").references(() => imports.id, { onDelete: "cascade" }),
    connectionId: text("connection_id").references(() => accountConnections.id, {
      onDelete: "cascade",
    }),
    date: timestamp("date", { withTimezone: true }).notNull(),
    // BUY | SELL | DIVIDEND | INTEREST | FEE | DEPOSIT | WITHDRAWAL | …
    // See INVESTMENT_ACTIVITY_TYPES in src/lib/investment-activity.ts.
    type: text("type").notNull(),
    symbol: text("symbol"),
    quantity: numeric("quantity", { precision: 30, scale: 10 }),
    price: numeric("price", { precision: 20, scale: 8 }),
    // The authoritative net cash movement. Fees are recorded beside it and are
    // never subtracted from it a second time.
    amount: numeric("amount", { precision: 20, scale: 4 }).notNull(),
    fees: numeric("fees", { precision: 20, scale: 4 }),
    // What this row's money is in. Never assume the account's currency: a
    // dollar fill on a euro-reporting account is still dollars.
    currency: text("currency").notNull().default("EUR"),
    description: text("description"),
    // The venue's own id for the movement, where it has one.
    externalId: text("external_id"),
    brokerPositionId: text("broker_position_id"),
    brokerOpenedAt: timestamp("broker_opened_at", { withTimezone: true }),
    brokerPositionSummary: boolean("broker_position_summary").notNull().default(false),
    // What the venue says this trade closed, when it says. Null means it did
    // not say — never zero, which would claim the trade broke even.
    realizedPnl: numeric("realized_pnl", { precision: 20, scale: 4 }),
    fingerprint: text("fingerprint").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("investment_activities_user_id").on(t.userId), unique("investment_activities_account_fingerprint").on(t.accountId, t.fingerprint)]
);

/**
 * What you owe. The other half of net worth.
 *
 * The app computed assets and called the result a patrimony, which is right
 * only for someone with no mortgage, no car loan and no card balance. Net worth
 * is assets minus liabilities; this is the minus.
 *
 * **A debt already showing as a negative account balance does not belong here.**
 * Accounts may legitimately go negative — credit cards, margin, overdrafts —
 * and such a balance has already reduced net worth once through `cash`.
 * Recording it again would subtract it twice. `accountId` is how a row says
 * which case it is: set, the balance already carries it and this is detail;
 * null, it is money owed that nothing else knows about, and it comes off the
 * total. Same declaration-not-inference rule as `balanceMeaning` on accounts.
 */
export const liabilities = pgTable("liabilities", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
  // mortgage | credit_card | personal_loan | car_loan | student | tax | other
  kind: text("kind").notNull().default("other"),
  /**
   * What is still owed today, as a positive number.
   *
   * Positive because "owing minus four hundred euros" is a sentence nobody
   * means, and a sign convention that flips halfway through a codebase is how
   * a debt ends up added to a total.
   */
  balance: numeric("balance", { precision: 18, scale: 2 }).notNull().default("0"),
  currency: text("currency").notNull().default("EUR"),
  /** Annual rate, as a percentage. 4.25 means 4.25%. */
  apr: numeric("apr", { precision: 6, scale: 3 }),
  /** What leaves your account for this each month, when it is a fixed figure. */
  monthlyPayment: numeric("monthly_payment", { precision: 18, scale: 2 }),
  /** When the last payment is due, where that is known. */
  endsOn: timestamp("ends_on", { withTimezone: true }),
  /**
   * Set only when this debt is already a negative balance on that account.
   * Then it is shown as detail and never subtracted a second time.
   */
  accountId: text("account_id").references(() => accounts.id, { onDelete: "set null" }),
  notes: text("notes"),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- BenchmarkPrices ----------
/**
 * A cached daily close series for one benchmark proxy.
 *
 * The comparison needs a price for every day the portfolio has history, which
 * is one network round trip for a whole series rather than one per day — but it
 * is still a fetch on the way to drawing a chart, and a page must not depend on
 * a third party answering before it can render. So the series is stored, and a
 * refresh tops it up.
 *
 * Keyed by symbol and day rather than by benchmark id: the id is this app's
 * label and could be re-pointed at a different listing, while the symbol is
 * what was actually priced. Storing what was measured, not what it was called.
 */
export const benchmarkPrices = pgTable(
  "benchmark_prices",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    /** The Yahoo symbol priced, e.g. "SXR8.DE". */
    symbol: text("symbol").notNull(),
    /** ISO day, "2026-08-31". Text so a day is a day and never a timezone. */
    date: text("date").notNull(),
    close: numeric("close", { precision: 20, scale: 6 }).notNull(),
    /**
     * The currency the venue quoted, stored beside the number as everywhere
     * else here. A close with no currency is not a price.
     */
    currency: text("currency").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique("benchmark_prices_symbol_date").on(t.symbol, t.date)]
);

// ---------- InvestmentActivityTags ----------
/**
 * Your own labels on a historical event.
 *
 * Reuses the `tags` table rather than growing a second vocabulary. A tag you
 * put on a transaction and a tag you put on a trade should be the same tag —
 * "mistake" filed twice under two spellings is two piles of one idea, and
 * neither is searchable as the other.
 *
 * The join is the same shape `transaction_tags` already uses, including the
 * cascade: deleting an event or a tag removes the link and nothing else.
 */
export const investmentActivityTags = pgTable(
  "investment_activity_tags",
  {
  userId: ownedBy(),
    activityId: text("activity_id")
      .notNull()
      .references(() => investmentActivities.id, { onDelete: "cascade" }),
    tagId: text("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.activityId, t.tagId] })]
);

// Classification belongs to a particular execution, never to its ticker.
export const tradeClassifications = pgTable("trade_classifications", {
  userId: ownedBy(),
  activityId: text("activity_id").primaryKey().references(() => investmentActivities.id, { onDelete: "cascade" }),
  assetType: text("asset_type"),
  riskLevel: text("risk_level"),
  expectedReturn: text("expected_return"),
  timeHorizon: text("time_horizon"),
  liquidity: text("liquidity"),
  apr: numeric("apr", { precision: 8, scale: 3 }),
  /** Replaced by `playlistIds`; still read by the version published before it. Dropped once that is gone. */
  legacyPlaylistId: text("playlist_id").references(() => playlists.id, { onDelete: "set null" }),
  /**
   * Every playlist this is in: one position can belong to several, and each
   * playlist counts all of it. Ids only, so deleting a playlist removes it
   * here (`deletePlaylist`) — an array element has no foreign key.
   */
  playlistIds: text("playlist_ids").array().notNull().default(sql`'{}'::text[]`),
  notes: text("notes"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ---------- Help and feedback ----------
/**
 * What someone wrote to whoever runs the site, kept as one of their own rows.
 *
 * `reader` is the one place a row crosses accounts, and only one way: the
 * owner may read them, never change them, and only in a transaction that says
 * so (`readFeedback` in actions/serviceStatus.ts). Without that second
 * condition the owner's own backup would carry everyone's messages.
 */
export const feedbackMessages = pgTable("feedback_messages", {
  userId: ownedBy(),
  id: text("id").primaryKey().$defaultFn(() => createId()),
  topic: text("topic").notNull(), // "problem" | "idea" | "question"
  message: text("message").notNull(),
  /** Site version and phone model, only when the person left the box ticked. */
  device: text("device"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index("feedback_messages_user_id").on(t.userId),
  index("feedback_messages_created_idx").on(t.createdAt),
  pgPolicy("own_rows", { for: "all", to: "public", using: sql`${t.userId} = current_setting('app.user_id', true)`, withCheck: sql`${t.userId} = current_setting('app.user_id', true)` }),
  pgPolicy("reader", { for: "select", to: "public", using: sql`current_setting('app.user_id', true) = 'owner' and current_setting('app.reads_feedback', true) = 'on'` }),
]).enableRLS();

// ---------- State of the service ----------
/**
 * What the owner's status page says happened: a page that failed, a backup made.
 *
 * Every row is the owner's, written as the owner (actions/serviceEvents.ts), so
 * nobody else can read one. A failure carries the page's pattern
 * ("/accounts/[id]"), never an address, a person or a message. One row per page
 * per hour with a count, so a page failing in a loop cannot fill the table.
 */
export const serviceEvents = pgTable("service_events", {
  userId: ownedBy(),
  kind: text("kind").notNull(), // "error" | "backup"
  area: text("area").notNull(),
  hour: timestamp("hour", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(1),
  lastAt: timestamp("last_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.kind, t.area, t.hour] }),
  pgPolicy("own_rows", { for: "all", to: "public", using: sql`${t.userId} = current_setting('app.user_id', true)`, withCheck: sql`${t.userId} = current_setting('app.user_id', true)` }),
]).enableRLS();
