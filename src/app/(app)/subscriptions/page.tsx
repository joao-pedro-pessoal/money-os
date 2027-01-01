import PhoneIcon from "@/components/PhoneIcon";
import { subscriptionCountText } from "@/lib/i18n/systemText";
import { currentLanguage } from "@/actions/language";
import { formatFor } from "@/lib/format";
import RetryableForm from "@/components/RetryableForm";
import { textForRequest } from "@/actions/pageLanguage";
import ResponsiveTable from "@/components/ResponsiveTable";
import {
  listSubscriptions,
  getSubscriptionTotals,
  submitSubscriptionCreation,
  toggleSubscription,
  deleteSubscription,
} from "@/actions/subscriptions";
import { listAccountsWithState } from "@/actions/accounts";
import { listCategories } from "@/actions/transactions";
import { CADENCES } from "@/lib/accounting/subscriptions";
import { SUPPORTED_CURRENCIES } from "@/lib/fx";
import { Money } from "@/components/PrivacyContext";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import Section from "@/components/Section";
import ArrangeOrder from "@/components/ArrangeOrder";
import { inSavedOrder } from "@/actions/orderStore";
import DonutChart from "@/components/DonutChart";
import SubscriptionEdit from "@/components/SubscriptionEdit";
import DueSubscriptionCharges from "@/components/DueSubscriptionCharges";
import AutomaticCharges from "@/components/AutomaticCharges";
import { getAutomaticCharges, getDueSubscriptionCharges } from "@/actions/subscriptionCharges";
import { listBillOccurrences } from "@/actions/bills";
import { localDay } from "@/lib/calendar/localDay";
import BillsToPay from "@/components/BillsToPay";

export default async function SubscriptionsPage() {
  const language = await currentLanguage();
  const { fmt, locale: numberLocale } = formatFor(language);
  const uiText = await textForRequest();
  const [subs, totals, accounts, categories, due, bills, automatic] = await Promise.all([
    listSubscriptions(),
    getSubscriptionTotals(),
    listAccountsWithState(),
    listCategories(),
    getDueSubscriptionCharges(),
    listBillOccurrences(),
    getAutomaticCharges(),
  ]);

  const expenseCategories = categories.filter((c) => c.kind === "expense");
  const editAccounts = accounts.map(({ id, name }) => ({ id, name }));
  const editCategories = expenseCategories.map(({ id, name }) => ({ id, name }));
  const edit = (s: (typeof subs)[number]) => (
    <SubscriptionEdit
      subscription={{
        id: s.id, name: s.name, amount: s.amount, currency: s.currency, cadence: s.cadence,
        nextChargeAt: s.nextChargeAt?.toISOString().slice(0, 10) ?? "",
        accountId: s.accountId, accountName: s.accountName,
        categoryId: s.categoryId, categoryName: s.categoryName, notes: s.notes,
      }}
      accounts={editAccounts}
      categories={editCategories}
    />
  );
  // The order the person arranged; without one, the most expensive first.
  const ordered = await inSavedOrder("subscriptions", subs, (s) => s.id);
  const active = ordered.filter((s) => s.active);
  const cancelled = ordered.filter((s) => !s.active);
  const priciest = subs.find((s) => s.active);

  return (
    <div className="space-y-8 ph-route">
      <BillsToPay bills={bills} accounts={due.accounts} categories={editCategories} baseCurrency={totals.baseCurrency}
        today={localDay()} locale={numberLocale} uiText={uiText} />
      <div>
        <div className="flex items-center justify-between gap-3">
          <h2 id="subscriptions" className="text-lg font-semibold ph-route-title scroll-mt-24"><span className="phone-only ph-icon-box"><PhoneIcon name="repeat" /></span>{uiText("Subscriptions")}</h2>
          <ArrangeOrder list="subscriptions" title="Subscriptions" items={active.map((s) => ({ id: s.id, label: s.name }))} />
        </div>
        <p className="text-xs text-[var(--muted)] mt-1 max-w-2xl">{uiText("What leaves every month whether you do anything or not. The totals on this page are what you have committed to; the money counts once, when each charge becomes an expense.")}</p>
      </div>

      <DueSubscriptionCharges charges={due.charges} accounts={due.accounts} />

      {subs.length > 0 && <AutomaticCharges on={automatic} waiting={due.waiting} />}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 ph-metrics">
        <div className="card p-4 ph-metric-main">
          <div className="text-xs text-[var(--muted)]">{uiText("Committed each month")}</div>
          <div className="text-2xl font-semibold mt-1">
            <Money value={totals.monthly} currency={totals.baseCurrency} />
          </div>
          <div className="text-xs text-[var(--muted)] mt-1">
            {subscriptionCountText(totals.activeCount,true,uiText)}{totals.inactiveCount > 0 && ` · ${subscriptionCountText(totals.inactiveCount,false,uiText)}`}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-[var(--muted)]">{uiText("Over a year")}</div>
          <div className="text-2xl font-semibold mt-1">
            <Money value={totals.yearly} currency={totals.baseCurrency} />
          </div>
          <div className="text-xs text-[var(--muted)] mt-1">{uiText("at today's prices")}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-[var(--muted)]">{uiText("Most expensive")}</div>
          <div className="text-2xl font-semibold mt-1"><span translate="no">{priciest?.name ?? "—"}</span></div>
          {priciest && (
            <div className="text-xs text-[var(--muted)] mt-1">
              <span translate="no">{fmt(priciest.yearly, priciest.currency)}</span>{uiText(" a year")}</div>
          )}
        </div>
      </div>

      {active.length > 0 && (
        <div className="card p-4">
          <DonutChart compact currency={totals.baseCurrency} data={active.filter((s) => s.monthlyInBase !== null).map((s) => ({ name: s.name, value: Math.round((s.monthlyInBase ?? 0) * 100) / 100 }))} />
        </div>
      )}

      {totals.unconverted.length > 0 && (
        <div className="card p-3 text-xs" style={{ borderColor: "var(--amber)" }}>{uiText("Left out of the totals: ")}{totals.unconverted.join(", ")}{uiText(" — no exchange rate yet. Refresh rates in Settings and these will be included.")}</div>
      )}

      <Section
        title="Active"
        defaultOpen
        essential
        summary={subscriptionCountText(active.length, true, uiText)}
      >
        {active.length === 0 ? (
          <div className="text-sm text-[var(--muted)] py-6 text-center">{uiText("Nothing here yet. Add the ones you already pay — streaming, storage, software, gym.")}</div>
        ) : (
          <div className="overflow-x-auto">
            <div className="table-scroll subscription-records" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table whitespace-nowrap">
              <thead>
                <tr>
                  <th>{uiText("Name")}</th>
                  <th className="text-right">{uiText("Each charge")}</th>
                  <th>{uiText("Every")}</th>
                  <th className="text-right">{uiText("Per year")}</th>
                  <th>{uiText("Next charge")}</th>
                  <th>{uiText("Account")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {active.map((s) => (
                  <tr key={s.id}>
                    <td className="font-medium">
                      <span translate="no">{s.name}</span>
                      {s.categoryName && (
                        <div className="text-xs text-[var(--muted)]"><span translate="no">{s.categoryName}</span></div>
                      )}
                    </td>
                    <td className="text-right">
                      <Money value={s.amount} currency={s.currency} />
                    </td>
                    <td className="text-xs text-[var(--muted)]">
                      {uiText(CADENCES.find((c) => c.value === s.cadence)?.label ?? s.cadence)}
                    </td>
                    <td className="text-right">
                      <Money value={s.yearly} currency={s.currency} />
                    </td>
                    <td className="text-xs">
                      {s.nextChargeOn ? (
                        <>
                          {s.nextChargeOn.toLocaleDateString(numberLocale)}
                          {s.daysAway !== null && (
                            <span
                              className={
                                s.daysAway <= 3 ? "text-[var(--amber)] ml-1" : "text-[var(--muted)] ml-1"
                              }
                            >
                              ({s.daysAway === 0 ? uiText("today") : uiText("in {0}d", { "0": s.daysAway })})
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="text-[var(--muted)]">—</span>
                      )}
                    </td>
                    <td className="text-xs text-[var(--muted)]"><span translate="no">{s.accountName ?? "—"}</span></td>
                    <td className="text-right">
                      <div className="flex flex-wrap items-center justify-end gap-x-2">
                        {edit(s)}
                        <form action={toggleSubscription}>
                          <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="active" value="false" />
                          <button type="submit" className="text-xs text-[var(--accent-text)] hover:underline">{uiText("Cancelled it")}</button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable></div>
          </div>
        )}
      </Section>

      {cancelled.length > 0 && (
        <Section title="Cancelled" summary={uiText("{0} stopped", { "0": cancelled.length })}>
          <p className="text-xs text-[var(--muted)] mb-3">{uiText("Kept on purpose: this is the record of what you stopped paying, and it's worth re-checking your statement in a month to confirm the charges really stopped.")}</p>
          <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table whitespace-nowrap">
            <tbody>
              {cancelled.map((s) => (
                <tr key={s.id}>
                  <td className="opacity-60"><span translate="no">{s.name}</span></td>
                  <td className="text-right opacity-60">
                    <Money value={s.yearly} currency={s.currency} />{uiText(" / year saved")}</td>
                  <td className="text-right">
                    <div className="flex flex-wrap items-center justify-end gap-x-2">
                      {edit(s)}
                      <form action={toggleSubscription}>
                        <input type="hidden" name="id" value={s.id} />
                          <input type="hidden" name="active" value="true" />
                        <button type="submit" className="text-xs text-[var(--accent-text)] hover:underline">{uiText("Resume")}</button>
                      </form>
                    </div>
                  </td>
                  <td className="text-right">
                    <form action={deleteSubscription}>
                      <input type="hidden" name="id" value={s.id} />
                      <ConfirmSubmitButton
                        label={uiText("Delete")}
                        confirmMessage={uiText("Delete \"{0}\" entirely? The record that you used to pay it goes too.", { "0": s.name })}
                      />
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable></div>
        </Section>
      )}

      <Section title="Add a subscription" defaultOpen essential={subs.length === 0} className="max-w-2xl">
        <RetryableForm action={submitSubscriptionCreation} fieldsClassName="space-y-3">
          <input aria-label={uiText("Name (e.g. Netflix)")} name="name" placeholder={uiText("Name (e.g. Netflix)")} className="input" required />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              aria-label={uiText("Amount per charge")}
              name="amount"
              type="number"
              step="0.01"
              min="0.01"
              placeholder={uiText("Amount per charge")}
              className="input"
              required
            />
            <select aria-label={uiText("Currency")} name="currency" className="input" defaultValue={totals.baseCurrency}>
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </select>
            <select aria-label={uiText("How often")} name="cadence" className="input" defaultValue="monthly">
              {CADENCES.map((c) => (
                <option key={c.value} value={c.value}>
                  {uiText(c.label ?? "")}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select aria-label={uiText("Account")} name="accountId" className="input" defaultValue="">
              <option value="">{uiText("Account — optional")}</option>
              {accounts.map((a) => (
                <option translate="no" key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select aria-label={uiText("Category")} name="categoryId" className="input" defaultValue="">
              <option value="">{uiText("Category — optional")}</option>
              {expenseCategories.map((c) => (
                <option translate="no" key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input aria-label={uiText("Next charge")} name="nextChargeAt" type="date" className="input" />
          </div>

          <input aria-label={uiText("Notes — optional")} name="notes" placeholder={uiText("Notes — optional")} className="input" />

          <button type="submit" className="btn w-full">{uiText("Add")}</button>
          <p className="text-xs text-[var(--muted)]">{uiText("The date is the next time you expect to be charged. It rolls forward on its own, so you set it once — leave it blank if you don't know and the cost still counts.")}</p>
        </RetryableForm>
      </Section>
    </div>
  );
}
