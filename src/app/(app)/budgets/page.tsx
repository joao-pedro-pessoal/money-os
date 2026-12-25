import PhoneIcon from "@/components/PhoneIcon";
import EditForm from "@/components/EditForm";
import RetryableForm from "@/components/RetryableForm";
import { textForRequest } from "@/actions/pageLanguage";
import { currentLanguage } from "@/actions/language";
import { formatFor } from "@/lib/format";
import {
  listBudgets,
  submitBudgetCreation,
  submitBudgetLimit,
  deleteBudget,
  setBudgetRollover,
  getUnbudgetedSpending,
} from "@/actions/budgets";
import { PERIODS, periodDates } from "@/lib/accounting/envelopes";
import { Money } from "@/components/PrivacyContext";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import Section from "@/components/Section";
import ArrangeOrder from "@/components/ArrangeOrder";
import { inSavedOrder } from "@/actions/orderStore";
import { budgetTone, TONE_COLOR } from "@/components/ProgressBars";
import Link from "next/link";
import BudgetPeriodFields from "@/components/BudgetPeriodFields";
import FilterLink from "@/components/FilterLink";
import BudgetPace from "@/components/BudgetPace";
import Fill from "@/components/Fill";
import Meter from "@/components/Meter";
import OpenDialog from "@/components/OpenDialog";
import RowMenu from "@/components/RowMenu";
import StillToSpend from "@/components/StillToSpend";
import { monthBudgetLine } from "@/lib/ui/phoneSummary";
import { localDay } from "@/lib/calendar/localDay";

export default async function BudgetsPage({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string }>;
}) {
  const { locale } = formatFor(await currentLanguage());
  const uiText = await textForRequest();
  const sp = await searchParams;
  const offset = Number(sp.offset ?? 0) || 0;

  const [listed, unbudgeted] = await Promise.all([listBudgets(offset), getUnbudgetedSpending()]);
  // The order the person arranged; without one, the fullest budget first.
  const data = { ...listed, items: await inSavedOrder("budgets", listed.items, (b) => b.id) };
  const today = localDay();

  const line = offset === 0 ? monthBudgetLine(data.items, new Date()) : null;
  const incomplete = data.items.some((b) => b.period === "monthly" && b.unconverted > 0);
  const periodName = offset === 0 ? uiText("Current period") : uiText(offset < 0 ? "Periods back: {0}" : "Periods ahead: {0}", { 0: Math.abs(offset) });
  const ranges = new Set(data.items.map((b) => periodDates(b.bounds, locale)));
  const budgetForm = (
    <RetryableForm action={submitBudgetCreation} className="max-w-2xl">
      <label className="block text-xs text-[var(--muted)]">{uiText("Name (e.g. Going out, Insurance)")}
        <input name="name" className="input mt-1" required />
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="block text-xs text-[var(--muted)]">{uiText("Limit")}
          <input name="limitAmount" type="number" step="0.01" min="0.01" className="input mt-1" required />
        </label>
        <BudgetPeriodFields today={today} />
      </div>

      <div>
        <div className="text-xs text-[var(--muted)] mb-2">{uiText("Categories this budget watches — pick as many as you like")}</div>
        {data.availableCategories.length === 0 ? (
          <div className="text-xs text-[var(--amber)]">{uiText("No expense categories yet.")}{" "}
            <Link href="/settings/categories" className="text-[var(--accent-text)]">{uiText("Create some first")}</Link>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
            {data.availableCategories.map((c) => (
              <label key={c.id} className="flex items-center gap-1.5 text-xs">
                <input type="checkbox" name="categoryIds" value={c.id} />
                <span className="truncate"><span translate="no">{c.name}</span></span>
              </label>
            ))}
          </div>
        )}
      </div>

      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" name="rollover" className="mt-0.5" />
        <span className="text-[var(--muted)]">{uiText("Carry the balance between periods. Unspent budget adds to the next one —")}{" "}
          <span className="text-[var(--foreground)]">{uiText("and so does overspend")}</span>{uiText(", because starting fresh after blowing through it is what makes this kind of budget pointless.")}</span>
      </label>

      <button type="submit" className="btn w-full">{uiText("Create budget")}</button>
      <p className="text-xs text-[var(--muted)]">{uiText("A monthly budget starts on the 1st and a weekly one on Monday. Change the date if yours starts on another day.")}</p>
    </RetryableForm>
  );

  /** The computer's page: one figure, then one line per budget with its actions behind "···". */
  const computer = (
    <div className="desktop-only space-y-4">
      <div className="page-head">
        <div>
          <h1 className="text-lg font-semibold">{uiText("Budgets")}</h1>
          {/* Budgets on different cycles share no dates; each row then says its own. */}
          <p className="page-head-sub">{ranges.size === 1 ? [...ranges][0] : periodName}</p>
        </div>
        <div className="page-head-actions">
          {offset !== 0 && <FilterLink href="/budgets" className="btn-secondary">{uiText("Current period")}</FilterLink>}
          <FilterLink href={`/budgets?offset=${offset - 1}`} className="btn-secondary" aria-label={uiText("Previous budget period")}><span className="inline-block rtl:-scale-x-100">←</span></FilterLink>
          <FilterLink href={`/budgets?offset=${offset + 1}`} className="btn-secondary" aria-label={uiText("Next budget period")}><span className="inline-block rtl:-scale-x-100">→</span></FilterLink>
          <OpenDialog name="budget" label="New budget" className="btn btn-plus" title="New budget">{budgetForm}</OpenDialog>
        </div>
      </div>

      {line && <div className="card p-5"><StillToSpend wide line={line} currency={data.baseCurrency} t={uiText} incomplete={incomplete} others={data.items.some((b) => b.period !== "monthly")} /></div>}

      {data.items.length === 0 ? (
        <div className="card p-8 text-center text-sm text-[var(--muted)] space-y-2">
          <p>{uiText("No budgets yet. Name one, pick how long it lasts and choose the categories it watches.")}</p>
          <p>{uiText("A budget moves no money; it only tells you how much is left.")}</p>
        </div>
      ) : (
        <div className="card p-5">
          <div className="flex justify-end -mt-2 -mb-2"><ArrangeOrder list="budgets" title="Budgets" items={data.items.map((b) => ({ id: b.id, label: b.name }))} /></div>
          <ul className="budget-rows">
            {data.items.map((b) => {
              const watching = b.categories.join(", ");
              const about = [
                watching === b.name ? "" : watching || uiText("no categories — watching nothing"),
                b.period === "monthly" && ranges.size === 1 ? "" : `${uiText(PERIODS.find((p) => p.value === b.period)?.label ?? "")}, ${periodDates(b.bounds, locale)}`,
              ].filter(Boolean).join(" · ");
              return (
                <li key={b.id}>
                  <div className="budget-row-head">
                    <div className="min-w-0">
                      <h2 translate="no">{b.name}</h2>
                      {about && <p>{about}</p>}
                    </div>
                    <div className="budget-row-left">
                      {b.remaining >= 0 && <span><Fill text={uiText("{0} left")} values={[<strong key="left"><Money value={b.remaining} currency={data.baseCurrency} /></strong>]} /></span>}
                      <RowMenu wide label={uiText("Actions for {0}", { 0: b.name })}>
                        <EditForm action={submitBudgetLimit} submitLabel="Save" fieldsClassName="flex gap-2 items-end" submitClassName="btn-secondary">
                          <input type="hidden" name="id" value={b.id} />
                          <label className="block text-xs text-[var(--muted)] flex-1">{uiText("Limit")}
                            <input name="limitAmount" type="number" step="0.01" min="0" defaultValue={b.limit} className="input mt-1" />
                          </label>
                        </EditForm>
                        <form action={setBudgetRollover} className="row-menu-group">
                          <input type="hidden" name="id" value={b.id} />
                          <input type="hidden" name="rollover" value={String(!b.rollover)} />
                          <p className="text-xs text-[var(--muted)]">{uiText(b.rollover ? "What is left, or overspent, carries into the next period." : "Each period starts from the full limit.")}</p>
                          <button type="submit" className="row-menu-item">{uiText(b.rollover ? "Start fresh each period" : "Carry the balance over")}</button>
                        </form>
                        <form action={deleteBudget} className="row-menu-group">
                          <input type="hidden" name="id" value={b.id} />
                          <ConfirmSubmitButton label={uiText("Delete")} confirmMessage={`Delete the budget "${b.name}"? Your transactions are untouched.`} />
                        </form>
                      </RowMenu>
                    </div>
                  </div>
                  <Meter percent={b.available > 0 ? b.percent : 100} tone={budgetTone(b)} mark={offset === 0 ? b.progress * 100 : undefined} />
                  <div className="budget-row-foot">
                    <p>
                      <BudgetPace budget={b} offset={offset} currency={data.baseCurrency} t={uiText} />
                      {b.carried !== 0 && <> · <span className={b.carried < 0 ? "text-[var(--red)]" : "text-[var(--green)]"}><bdi dir="ltr">{b.carried > 0 ? "+" : "−"}<Money value={Math.abs(b.carried)} currency={data.baseCurrency} /></bdi>{uiText(" carried in")}</span></>}
                      {b.unconverted > 0 && <span className="block text-[var(--amber)]">{uiText("Incomplete total — missing exchange rates.")}</span>}
                    </p>
                    <p><Fill text={uiText("{0} of {1}")} values={[<Money key="spent" value={b.spent} currency={data.baseCurrency} />, <Money key="limit" value={b.available} currency={data.baseCurrency} />]} /></p>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {offset === 0 && (unbudgeted.categories.length > 0 || unbudgeted.uncategorised > 0 || unbudgeted.unconverted.length > 0) && (
        <div className="card p-5">
          <h2 className="text-sm font-medium">{uiText("Not in any budget yet")}</h2>
          <p className="text-xs text-[var(--muted)] mt-1">{uiText("Spent this month")}</p>
          <ul className="budget-loose">
            {unbudgeted.categories.map((c) => <li key={c.id}><span translate="no">{c.name}</span><Money value={c.amount} currency={unbudgeted.baseCurrency} /></li>)}
            {unbudgeted.uncategorised > 0 && <li><Link href="/transactions" className="text-[var(--accent-text)]">{uiText("No category")}</Link><Money value={unbudgeted.uncategorised} currency={unbudgeted.baseCurrency} /></li>}
          </ul>
          {unbudgeted.unconverted.length > 0 && <p role="status" className="text-xs text-[var(--amber)] mt-2">{uiText("Incomplete total — missing exchange rates.")}</p>}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6 ph-route page-medium">
      {computer}
      <div className="phone-only space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-lg font-semibold ph-route-title"><span className="phone-only ph-icon-box"><PhoneIcon name="pie" /></span>{uiText("Budgets")}</h1>
          <p className="text-xs text-[var(--muted)] mt-1 max-w-2xl">{uiText("A limit you set on what you intend to spend. Budgets move no money and hold no money — going over costs you nothing except knowing that you did.")}{" "}
            <Link href="/buckets" className="text-[var(--accent-text)] hover:underline">{uiText("Buckets")}</Link>{" "}{uiText("are the opposite: real money set aside inside an account.")}</p>
        </div>
        {/* Each budget has its own cycle now, so stepping moves every one of
            them by one of its own periods rather than by a shared month. */}
        <div className="flex items-center gap-2 text-sm">
          <FilterLink href={`/budgets?offset=${offset - 1}`} className="btn-secondary" aria-label={uiText("Previous budget period")}>
            ←
          </FilterLink>
          <span className="text-xs text-[var(--muted)] min-w-[7rem] text-center">
            {periodName}
          </span>
          <FilterLink href={`/budgets?offset=${offset + 1}`} className="btn-secondary" aria-label={uiText("Next budget period")}>
            →
          </FilterLink>
        </div>
      </div>

      {data.items.length > 0 && (
        <div className="card p-4 budget-summary">
          <div className="flex justify-end -mt-1 mb-2"><ArrangeOrder list="budgets" title="Budgets" items={data.items.map((b) => ({ id: b.id, label: b.name }))} /></div>
        </div>
      )}

      {(data.items.some(b => b.unconverted > 0) || unbudgeted.unconverted.length > 0) && <p role="status" className="card p-3 text-xs text-[var(--amber)]">{uiText("Spending totals are incomplete because an exchange rate is missing. Refresh rates in Settings.")}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 ph-metrics">
        <div className="card p-4 ph-metric-main">
          <div className="text-xs text-[var(--muted)]">{uiText("Budgeted per month")}</div>
          <div className="text-xl font-semibold mt-1">
            <Money value={data.totalMonthly} currency={data.baseCurrency} />
          </div>
          <div className="text-xs text-[var(--muted)] mt-1">{uiText("every period normalised to a month, so they can be compared")}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-[var(--muted)]">{uiText("Budgets")}</div>
          <div className="text-xl font-semibold mt-1">{data.items.length}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-[var(--muted)]">{uiText("Over limit")}</div>
          <div
            className="text-xl font-semibold mt-1"
            style={{ color: data.overCount > 0 ? "var(--red)" : undefined }}
          >
            {data.overCount}
          </div>
        </div>
      </div>

      {data.items.length === 0 ? (
        <div className="card p-8 text-center text-sm text-[var(--muted)]">{uiText("No budgets yet. Create one below — name it what you like, pick its period, and choose the categories it should watch.")}</div>
      ) : (
        <div className="space-y-4">
          {data.items.map((b) => (
            <div key={b.id} className="card p-4">
              {b.unconverted > 0 && <p className="text-xs text-[var(--amber)] mb-2">{uiText("Incomplete total — missing exchange rates.")}</p>}
              <div className="flex justify-between items-baseline gap-3 flex-wrap mb-2">
                <div>
                  <span className="text-sm font-medium"><span translate="no">{b.name}</span></span>
                  <span className="text-xs text-[var(--muted)] ml-2">
                    {uiText(PERIODS.find((p) => p.value === b.period)?.label ?? "").toLowerCase()} · {periodDates(b.bounds, locale)}
                  </span>
                </div>
                <div className="text-xs">
                  <Money value={b.spent} currency={data.baseCurrency} />{uiText(" of")}{" "}
                  <Money value={b.available} currency={data.baseCurrency} />
                  <span
                    className="ml-2"
                    style={{ color: b.remaining < 0 ? "var(--red)" : "var(--muted)" }}
                  >
                    {b.remaining < 0 ? uiText("over by ") : uiText("left ")}
                    <Money value={Math.abs(b.remaining)} currency={data.baseCurrency} />
                  </span>
                </div>
              </div>

              <div className="h-2 rounded-full overflow-hidden bg-[var(--surface-2)] relative">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(b.percent, 100)}%`,
                    background: TONE_COLOR[budgetTone(b)],
                  }}
                />
                {/* Where the period is, so "80% spent" reads against "40% gone". */}
                {offset === 0 && (
                  <div
                    className="absolute top-0 bottom-0 w-px bg-[var(--foreground)] opacity-40"
                    style={{ left: `${Math.round(b.progress * 100)}%` }}
                    title={uiText("{0}% through the period", { "0": Math.round(b.progress * 100) })}
                  />
                )}
              </div>

              <div className="flex justify-between items-center mt-2 gap-3 flex-wrap">
                <div className="text-xs text-[var(--muted)]">
                  {b.categories.join(", ") || uiText("no categories — watching nothing")}
                  {b.carried !== 0 && (
                    <>
                      {" · "}
                      <span style={{ color: b.carried < 0 ? "var(--red)" : "var(--green)" }}>
                        {b.carried > 0 ? "+" : "−"}
                        <Money value={Math.abs(b.carried)} currency={data.baseCurrency} />{uiText(" carried in")}</span>
                    </>
                  )}
                  {b.pacingOver && (
                    <span className="text-[var(--amber)]">{uiText(" · ahead of pace")}</span>
                  )}
                </div>

                <div className="budget-actions flex items-center gap-3 flex-wrap min-w-0">
                  <form action={setBudgetRollover}>
                    <input type="hidden" name="id" value={b.id} />
                    <input type="hidden" name="rollover" value={String(!b.rollover)} />
                    <button
                      type="submit"
                      className="badge border text-xs"
                      style={{
                        borderColor: b.rollover ? "var(--accent)" : "var(--border)",
                        color: b.rollover ? "var(--accent-text)" : "var(--muted)",
                      }}
                      title={
                        b.rollover
                          ? uiText("Unspent budget carries forward — and so does overspend. Click to stop.")
                          : uiText("Each period starts fresh. Click to carry the balance forward.")
                      }
                    >
                      {b.rollover ? uiText("rolls over") : uiText("resets")}
                    </button>
                  </form>

                  <EditForm action={submitBudgetLimit} submitLabel="Save" fieldsClassName="flex gap-1 items-center" submitClassName="text-xs text-[var(--accent-text)] hover:underline">
                    <input type="hidden" name="id" value={b.id} />
                    <input
                      name="limitAmount"
                      type="number"
                      step="0.01"
                      min="0"
                      defaultValue={b.limit}
                      className="input input-narrow budget-limit text-xs py-1"
                      aria-label={uiText("Limit for {0}", { "0": b.name })}
                    />
                  </EditForm>

                  <form action={deleteBudget}>
                    <input type="hidden" name="id" value={b.id} />
                    <ConfirmSubmitButton
                      label={uiText("Delete")}
                      confirmMessage={`Delete the budget "${b.name}"? Your transactions are untouched.`}
                    />
                  </form>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}


      {(unbudgeted.categories.length > 0 || unbudgeted.uncategorised > 0) && (
        <div className="card p-3 text-xs space-y-1" style={{ borderColor: "var(--amber)" }}>
          {unbudgeted.uncategorised > 0 && (
            <div>
              <Money value={unbudgeted.uncategorised} currency={unbudgeted.baseCurrency} />{uiText(" spent this month with no category, so no budget can see it.")}{" "}
              <Link href="/transactions" className="text-[var(--accent-text)] hover:underline">{uiText("Categorise it")}</Link>
            </div>
          )}
          {unbudgeted.categories.length > 0 && (
            <div className="text-[var(--muted)]">{uiText("No budget watches:")}{" "}
              <span translate="no">{unbudgeted.categories.slice(0, 5).map((c) => `${c.name} (${c.amount.toFixed(0)})`).join(", ")}</span>
              {unbudgeted.categories.length > 5 && ` +${unbudgeted.categories.length - 5}`}
            </div>
          )}
        </div>
      )}

      {/* Keep a stable default so creating the first budget does not hide its confirmation. */}
      <Section title="New budget" defaultOpen essential>
        {budgetForm}
      </Section>
      </div>
    </div>
  );
}
