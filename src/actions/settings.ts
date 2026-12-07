"use server";
import { requireServerSession } from "./requestSession";

import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { accounts, appSettings } from "@/db/schema";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { DEFAULT_BASE_CURRENCY, SUPPORTED_CURRENCIES } from "@/lib/fx";
import { parseFavourites, serialiseFavourites } from "@/lib/fx/favourites";
import {
  DEFAULT_DASHBOARD_WINDOW_PREFERENCES,
  dashboardWindowConfiguration,
  normalizeDashboardWindowPreferences,
  type DashboardWindowId,
  type DashboardWindowConfiguration,
  type DashboardWindowState,
} from "@/lib/dashboard/windows";

import { HOME_CARD_FIGURES, normalizeHomeCard, parseHomeCard, type HomeCardFigure } from "@/lib/dashboard/homeCard";

const BASE_CURRENCY_KEY = "base_currency";

/** The currency every total is shown in. Falls back to EUR if never set. */
export async function getBaseCurrency(): Promise<string> {
  await requireServerSession();
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, BASE_CURRENCY_KEY));
  return row?.value ?? DEFAULT_BASE_CURRENCY;
}

export async function setBaseCurrency(formData: FormData) {
  await requireServerSession();
  const currency = String(formData.get("baseCurrency") ?? "").trim().toUpperCase();
  if (!SUPPORTED_CURRENCIES.some((c) => c.code === currency)) {
    throw new Error(`Unsupported currency: ${currency}`);
  }

  await db
    .insert(appSettings)
    .values({ key: BASE_CURRENCY_KEY, value: currency, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [appSettings.userId, appSettings.key],
      set: { value: currency, updatedAt: new Date() },
    });

  // Every page shows money, so they all need re-rendering.
  revalidatePath("/", "layout");
}

const FAVOURITE_CURRENCIES_KEY = "favourite_currencies";

/**
 * The currencies the dashboard offers as a display choice.
 *
 * Stored as a comma-separated string in the settings table, so this needed no
 * migration. The base currency is always included by parseFavourites — it is
 * the denomination every stored figure is already comparable in, and removing
 * it would leave the app with nothing safe to fall back to.
 */
export async function getFavouriteCurrencies(): Promise<string[]> {
  await requireServerSession();
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, FAVOURITE_CURRENCIES_KEY));
  return parseFavourites(row?.value ?? null, await getBaseCurrency());
}

export async function setFavouriteCurrencies(formData: FormData) {
  await requireServerSession();
  const chosen = formData.getAll("favouriteCurrencies").map(String);
  const base = await getBaseCurrency();

  // Only currencies the app can actually convert into. Saving one without a
  // rate would offer a display option that renders nothing.
  const supported = chosen.filter((c) =>
    SUPPORTED_CURRENCIES.some((s) => s.code === c.trim().toUpperCase())
  );

  const value = serialiseFavourites(supported, base);

  await db
    .insert(appSettings)
    .values({ key: FAVOURITE_CURRENCIES_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [appSettings.userId, appSettings.key],
      set: { value, updatedAt: new Date() },
    });

  revalidatePath("/settings");
  revalidatePath("/");
}

const DASHBOARD_CURRENCY_KEY = "dashboard_currency";

/**
 * The currency the dashboard opens in.
 *
 * Separate from the base currency on purpose. The base is what every total is
 * *stored and compared* in — changing it changes what the app keeps. This only
 * changes what the dashboard renders, so someone who banks in euros but thinks
 * about their portfolio in dollars doesn't have to choose between the two.
 *
 * Everything outside the dashboard stays in the base, which is why the setting
 * is named for the dashboard rather than called a second base.
 */
export async function getDashboardCurrency(): Promise<string | null> {
  await requireServerSession();
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, DASHBOARD_CURRENCY_KEY));
  const saved = row?.value?.trim().toUpperCase() ?? "";
  if (saved === "") return null;

  // Only honoured while it is still a favourite. Removing a currency from the
  // favourites shouldn't leave the dashboard stuck in it.
  const favourites = await getFavouriteCurrencies();
  return favourites.includes(saved) ? saved : null;
}

export async function setDashboardCurrency(formData: FormData) {
  await requireServerSession();
  const raw = String(formData.get("dashboardCurrency") ?? "").trim().toUpperCase();
  const favourites = await getFavouriteCurrencies();

  // An empty value means "same as the base", which is the default and is
  // stored as empty rather than as the base code — so changing the base later
  // follows along instead of pinning the dashboard to the old one.
  const value = raw !== "" && favourites.includes(raw) ? raw : "";

  await db
    .insert(appSettings)
    .values({ key: DASHBOARD_CURRENCY_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [appSettings.userId, appSettings.key],
      set: { value, updatedAt: new Date() },
    });

  revalidatePath("/settings");
  revalidatePath("/");
}

const DEFAULT_ACCOUNT_KEY = "defaultAccountId";

const DASHBOARD_WINDOWS_KEY = "dashboard_windows";

export async function getDashboardWindowPreferences(): Promise<DashboardWindowConfiguration> {
  await requireServerSession();
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, DASHBOARD_WINDOWS_KEY));
  if (!row?.value) return dashboardWindowConfiguration(null);
  try {
    return dashboardWindowConfiguration(JSON.parse(row.value));
  } catch {
    return dashboardWindowConfiguration(null);
  }
}

export async function setDashboardWindowPreferences(formData: FormData) {
  await requireServerSession();
  const values: Record<string, DashboardWindowState> = {};
  for (const id of Object.keys(DEFAULT_DASHBOARD_WINDOW_PREFERENCES) as DashboardWindowId[]) {
    const state = String(formData.get(`dashboardWindow_${id}`) ?? "");
    values[id] = state === "visible" || state === "minimized" || state === "hidden" ? state : DEFAULT_DASHBOARD_WINDOW_PREFERENCES[id];
  }
  const value = JSON.stringify({ ...normalizeDashboardWindowPreferences(values), _panelVersion: randomUUID() });
  await db.insert(appSettings).values({ key: DASHBOARD_WINDOWS_KEY, value, updatedAt: new Date() }).onConflictDoUpdate({
    target: [appSettings.userId, appSettings.key],
    set: { value, updatedAt: new Date() },
  });
  revalidatePath("/");
  revalidatePath("/settings");
  revalidatePath("/investments/analysis");
}

/**
 * The account a new transaction starts on.
 *
 * Almost every hand-entered transaction comes from the same place — physical
 * cash, usually, since that is the one account no connector fills in for you.
 * Picking it from a list of six every time is friction on the one screen where
 * friction decides whether the app gets used at all.
 *
 * Null when nothing is set, or when what was set has since been archived or
 * deleted. Checked rather than trusted: a form defaulting to an account that no
 * longer exists would fail on submit with an error about a foreign key, which
 * says nothing to anybody.
 */
export async function getDefaultAccountId(): Promise<string | null> {
  await requireServerSession();
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, DEFAULT_ACCOUNT_KEY));
  const saved = row?.value?.trim() ?? "";
  if (saved === "") return null;

  const [account] = await db.select().from(accounts).where(eq(accounts.id, saved));
  return account && account.active ? account.id : null;
}

export async function setDefaultAccountId(formData: FormData) {
  await requireServerSession();
  const raw = String(formData.get("defaultAccountId") ?? "").trim();

  /**
   * Empty means "no default", which is the state before anyone chooses one and
   * a legitimate thing to go back to. An id that names nothing is stored as
   * empty rather than kept, so a deleted account cannot linger as a setting.
   */
  let value = "";
  if (raw !== "") {
    const [account] = await db.select().from(accounts).where(eq(accounts.id, raw));
    if (account && account.active) value = account.id;
  }

  await db
    .insert(appSettings)
    .values({ key: DEFAULT_ACCOUNT_KEY, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: [appSettings.userId, appSettings.key],
      set: { value, updatedAt: new Date() },
    });

  revalidatePath("/settings");
  revalidatePath("/transactions");
}

const HOME_CARD_KEY = "home_card_figures";

/** The figures under the total on Home's first card (lib/dashboard/homeCard). */
export async function getHomeCardFigures(): Promise<HomeCardFigure[]> {
  await requireServerSession();
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, HOME_CARD_KEY));
  return parseHomeCard(row?.value);
}

export async function setHomeCardFigures(formData: FormData) {
  await requireServerSession();
  const chosen = formData.getAll("homeCard").map(String).filter((id) => (HOME_CARD_FIGURES as readonly string[]).includes(id));
  const value = JSON.stringify(normalizeHomeCard(chosen));
  await db.insert(appSettings).values({ key: HOME_CARD_KEY, value, updatedAt: new Date() }).onConflictDoUpdate({
    target: [appSettings.userId, appSettings.key],
    set: { value, updatedAt: new Date() },
  });
  revalidatePath("/");
  revalidatePath("/settings");
}
