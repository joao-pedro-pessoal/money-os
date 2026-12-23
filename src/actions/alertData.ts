import { privateSnapshot } from "./privateSnapshot";
import { withWork, WorkLimitedError } from "./workGate";
import { requireServerSession, SessionRequiredError } from "./requestSession";
import { currentInvestments } from "@/actions/releaseEdition";
import { availablePath } from "@/lib/release/edition";


import { db } from "@/db/client";
import { subscriptions, watchlistItems, accounts, bucketAllocations, holdings } from "@/db/schema";
import { valuationAge } from "@/lib/portfolio/valuation";
import { and, eq } from "drizzle-orm";
import { listBudgets } from "./budgets";
import { listConnections } from "./connections";
import { getPortfolioItems } from "./dashboard";
import { getBaseCurrency } from "./settings";
import { getDueSubscriptionCharges } from "./subscriptionCharges";
import { listOverdueBills } from "./bills";
import { isOwner } from "./owner";
import { getServiceNotices } from "./serviceStatus";
import { reconciliationState } from "@/lib/accounting";
import { nextCharge, daysUntil, isCadence } from "@/lib/accounting/subscriptions";
import {
  budgetAlerts,
  subscriptionAlerts,
  chargeToConfirmAlerts,
  overdueBillAlerts,
  valuationAlerts,
  accountAlerts,
  connectionAlerts,
  watchlistAlerts,
  portfolioAlerts,
  serviceAlerts,
  sortAlerts,
  type Alert,
} from "@/lib/alerts/rules";

/**
 * Everything worth telling you about, gathered from what the app already knows.
 *
 * It reads through the same actions the pages read — `listBudgets`,
 * `listConnections`, `getPortfolioItems` — rather than querying its own way.
 * An alert that disagreed with the page it points at would be worse than no
 * alert, and the only way to guarantee it cannot is to read the same source.
 *
 * Every rule lives in `src/lib/alerts/rules.ts` and is tested there. This
 * function does no deciding; it only fetches and shapes.
 */
async function calculateAlerts(investmentsEnabled: boolean): Promise<{ alerts: Alert[]; currency: string }> {
  const today = new Date();

  const [budgets, connections, portfolio, base, subs, watch, accountRows, allocations, due, holdingRows, overdueBills, service] =
    await Promise.all([
      listBudgets(),
      investmentsEnabled ? listConnections() : [],
      investmentsEnabled ? getPortfolioItems() : {items:[],baseCurrency:""},
      getBaseCurrency(),
      db.select().from(subscriptions).where(and(eq(subscriptions.active, true), eq(subscriptions.isBill, false))),
      investmentsEnabled ? db.select().from(watchlistItems) : [],
      db.select().from(accounts).where(eq(accounts.active, true)),
      db.select().from(bucketAllocations),
      // The same list the dashboard and Subscriptions page ask you to answer.
      getDueSubscriptionCharges(),
      investmentsEnabled ? db.select().from(holdings) : [],
      listOverdueBills(),
      // Whoever runs the site also hears about the site. Its log failing must not silence the rest.
      isOwner().then(owner => (owner ? getServiceNotices() : null)).catch(() => { console.error("service_notices_unavailable"); return null; }),
    ]);

  const alerts: Alert[] = [];

  alerts.push(
    ...budgetAlerts(
      budgets.items.map((b) => ({
        id: b.id,
        category: b.name,
        currency: budgets.baseCurrency,
        spent: b.spent,
        available: b.available,
        progress: b.progress,
      }))
    )
  );

  alerts.push(
    ...subscriptionAlerts(
      subs.map((s) => {
        const cadence = isCadence(s.cadence) ? s.cadence : "monthly";
        // The stored date is the anchor, rolled forward as the Subscriptions
        // page rolls it — read raw, it sat in the past from the second month on
        // and no charge was ever announced again. No date, no alert: the day
        // the subscription was created is not a charge day.
        const next = nextCharge(s.nextChargeAt, cadence, today);
        return {
          id: s.id,
          name: s.name,
          amount: Number(s.amount),
          currency: s.currency,
          daysUntil: daysUntil(next, today),
        };
      }),
      // A stored date means the charge day is asked about as a charge to
      // confirm, answered or not; see `subscriptionAlerts`.
      new Set(subs.filter((s) => s.nextChargeAt !== null).map((s) => s.id))
    )
  );

  if (service) alerts.push(...serviceAlerts(service));
  alerts.push(...chargeToConfirmAlerts(due.charges), ...overdueBillAlerts(overdueBills));

  alerts.push(
    ...valuationAlerts(
      holdingRows.flatMap((h) => {
        const age = valuationAge(
          { assetType: h.assetType, quoteSymbol: h.quoteSymbol, lastPriceUpdate: h.lastPriceUpdate },
          today
        );
        return age ? [{ id: h.id, name: h.name ?? h.symbol, days: age.days, limit: age.limit }] : [];
      })
    )
  );

  alerts.push(
    ...accountAlerts(
      accountRows.map((a) => {
        const state = reconciliationState(
          {
            id: a.id,
            balance: Number(a.balance),
            investedValue: a.investedValue === null ? null : Number(a.investedValue),
          },
          allocations.map((x) => ({
            accountId: x.accountId,
            amount: Number(x.amount),
          })),
          a.lastManualUpdate ?? a.createdAt,
          today
        );

        /**
         * Only manual accounts can be stale in the sense that matters: a synced
         * one is answered for by its connection, and the connection rules cover
         * that. Saying both would be two alerts about one silence.
         */
        const synced = a.lastManualUpdate === null;
        const days = synced
          ? null
          : Math.floor((today.getTime() - (a.lastManualUpdate as Date).getTime()) / 86_400_000);

        return {
          id: a.id,
          name: a.name,
          daysSinceUpdate: days,
          overAllocated: state === "OVERALLOCATED",
        };
      })
    )
  );

  alerts.push(
    ...connectionAlerts(
      connections.map((c) => ({
        id: c.id,
        platform: c.platform,
        freshness: c.freshness,
        lastError: c.lastSyncError ?? null,
      }))
    )
  );

  alerts.push(
    ...watchlistAlerts(
      watch.map((w) => ({
        id: w.id,
        symbol: w.symbol,
        currentPrice: w.currentPrice === null ? null : Number(w.currentPrice),
        targetPrice: w.targetPrice === null ? null : Number(w.targetPrice),
      }))
    )
  );

  /**
   * `atCost` is the app's own flag for a holding whose value is what it cost
   * because nothing priced it — the same rows the Investments table labels.
   * Untagged value is what has no asset type, so it counts in the total and in
   * no risk breakdown.
   */
  alerts.push(
    ...portfolioAlerts({
      unpricedCount: portfolio.items.filter((i) => i.atCost).length,
      untaggedValue:
        Math.round(
          (portfolio.items
            .filter((i) => i.assetType === null)
            .reduce((s, i) => s + i.value, 0) +
            Number.EPSILON) * 100
        ) / 100,
      currency: base,
    })
  );

  return { alerts: sortAlerts(alerts.filter(alert => availablePath(alert.href, investmentsEnabled ? "full" : "money"))), currency: base };
}

export type AlertsRead = { alerts: Alert[]; currency: string; checkedAt?: string; retryAfter?: number; unavailable?: boolean };

/** Trusted RSC use shares calculations, without spending the public RPC budget. */
export async function pageAlerts(): Promise<AlertsRead> {
  await requireServerSession();
  try {
    const investments = await currentInvestments();
    const snapshot = await privateSnapshot(`alerts:v1:${investments ? "full" : "money"}`, () => withWork("alerts-work", () => calculateAlerts(investments)));
    return { ...snapshot.value, checkedAt: snapshot.generatedAt };
  } catch (error) {
    if (error instanceof WorkLimitedError) return { alerts: [], currency: "", retryAfter: error.retryAfter };
    if (error instanceof SessionRequiredError) throw error;
    // A bell outage must not blank every page or log private SQL parameters.
    console.error("alerts_snapshot_unavailable");
    return { alerts: [], currency: "", unavailable: true };
  }
}
