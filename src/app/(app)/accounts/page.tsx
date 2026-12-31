import { currentInvestments } from "@/actions/releaseEdition";
import { textForRequest } from "@/actions/pageLanguage";
import RetryableForm from "@/components/RetryableForm";
import ResponsiveTable from "@/components/ResponsiveTable";
import {
  listAccountsWithState,
  submitAccountCreation,
  listArchivedAccounts,
  unarchiveAccount,
  listRemovableAccounts,
  removeEmptyAccounts,
} from "@/actions/accounts";
import { listConnections } from "@/actions/connections";
import { getAccountPlatformTotals } from "@/actions/platformTotals";
import ConnectablePlatforms from "@/components/ConnectablePlatforms";
import { platformOptions } from "@/lib/connectors/catalogue";
import { Money } from "@/components/PrivacyContext";
import TidyEmptyAccounts from "@/components/TidyEmptyAccounts";
import ArchivedNotice from "@/components/ArchivedNotice";
import PageTabs from "@/components/PageTabs";
import { ACCOUNTS_TABS } from "@/lib/navigation";
import BalanceMeaningField from "@/components/BalanceMeaningField";
import Link from "next/link";
import Section from "@/components/Section";
import ArrangeOrder from "@/components/ArrangeOrder";
import DonutChart from "@/components/DonutChart";
import AccountQuick from "@/components/AccountQuick";
import TryQuickEntry from "@/components/TryQuickEntry";
import { getAccountComposition } from "@/actions/dashboard";
import { getBaseCurrency } from "@/actions/settings";
import { getNetWorth } from "@/actions/networth";
import { listLiabilities } from "@/actions/liabilities";
import PhoneAccounts from "@/components/PhoneAccounts";
import { listBankConnections } from "@/actions/banking";
import { bankingAllowed } from "@/actions/bankingAccess";
import { currentLanguage } from "@/actions/language";
import { bankDates } from "@/lib/banking/words";
import { formatFor } from "@/lib/format";

const STATE_COLOR: Record<string, string> = {
  RECONCILED: "text-[var(--green)]",
  STALE: "text-[var(--amber)]",
  OVERALLOCATED: "text-[var(--red)]",
};

/** In place of "up to date": the bank says so, and when. */
async function BankState({ ok, label, detail }: { ok: boolean; label: string; detail: string | null }) {
  const uiText = await textForRequest();
  return <Link href="/import/bank" className="hover:underline">
    <span className={ok ? "text-[var(--green)]" : "text-[var(--amber)]"}>{label}</span>
    {detail && <span className="block text-xs text-[var(--muted)] first-letter:uppercase">{uiText("read {when}", { when: detail })}</span>}
  </Link>;
}

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ archived?: string | string[] }> }) {
  const { archived: archivedId } = await searchParams;
  const investmentsEnabled = await currentInvestments();
  const uiText = await textForRequest();
  const [accounts, archived, platformTotals, removable, connections, composition, baseCurrency, worth, debts] =
    await Promise.all([
      listAccountsWithState(),
      listArchivedAccounts(),
      getAccountPlatformTotals(),
      listRemovableAccounts(),
      listConnections(),
      getAccountComposition(),
      getBaseCurrency(),
      getNetWorth(),
      listLiabilities(),
    ]);

  // Only while it is still archived: undoing it, here or on another device, ends the notice.
  const justArchived = archived.find((a) => a.id === archivedId);

  // The owner of a private copy, with banks turned on; nobody else sees any of it.
  const canConnectBank = await bankingAllowed();
  const { moment } = bankDates(uiText, formatFor(await currentLanguage()).locale);
  const banks = new Map((canConnectBank ? await listBankConnections() : []).map(c => [c.accountId, {
    ok: c.problem === null, label: c.problem === null ? uiText("Connected to the bank") : uiText("Needs attention"),
    detail: c.lastReadAt && moment(c.lastReadAt),
  }]));

  // What could be connected instead of typed in, and what already is.
  const options = platformOptions(
    connections.map((c) => ({
      platform: c.platform,
      accountName: c.accountName,
    })),
  );

  return (
    <div className="space-y-6">
      <h1 className="text-lg font-semibold">{uiText("Accounts")}</h1>
      <p className="simple-only text-sm text-[var(--muted)]">{uiText("Each account’s balance and available cash. Choose its name for details and reserved money.")}</p>
      <PageTabs tabs={ACCOUNTS_TABS} />
      {justArchived && <ArchivedNotice key={justArchived.id} id={justArchived.id} name={justArchived.name} />}
      <div className="phone-only">
        <PhoneAccounts uiText={uiText} currency={baseCurrency} cash={worth.cash}
          accounts={accounts.map(a => ({ id: a.id, name: a.name, institution: a.institution, accountType: a.accountType, currency: a.currency, balance: a.balance, bank: banks.get(a.id) }))}
          connectBank={canConnectBank}
          composition={composition.map(row => ({ name: row.name, value: row.composition.total }))}
          debts={debts.items.filter(d => d.active && d.accountId === null).map(d => ({ id: d.id, name: d.name, balance: d.balance, currency: d.currency, monthlyPayment: d.monthlyPayment }))}
          debtTotal={worth.liabilities} />
      </div>
      {(accounts.length > 1 || canConnectBank) && <div className="desktop-only"><div className="flex flex-wrap gap-2 mt-6">
        {accounts.length > 1 && <TryQuickEntry kind="transfer" label="Send money" />}
        {canConnectBank && <Link href="/import/bank/connect" className="btn-secondary">{uiText("Connect a bank")}</Link>}
      </div></div>}

      <TidyEmptyAccounts
        removable={removable.map((a) => ({
          id: a.id,
          name: a.name,
          institution: a.institution,
        }))}
        action={removeEmptyAccounts}
      />

      <Section className="desktop-only" title="Accounts" defaultOpen essential summary={<>{uiText("{0} active", { "0": accounts.length })} <ArrangeOrder list="accounts" title="Accounts" items={accounts.map((a) => ({ id: a.id, label: a.name }))} /></>}>
        {composition.some((row) => row.composition.total > 0) && (
          <div className="mb-4">
            <DonutChart compact currency={baseCurrency} data={composition.filter((row) => row.composition.total > 0).map((row) => ({ name: row.name, value: row.composition.total }))} />
            <p className="text-xs text-[var(--muted)] mt-3">{uiText("Choose a balance to change it or add an entry.")}</p>
          </div>
        )}
        <div className="table-scroll mobile-records account-records" role="region" aria-label={uiText("Accounts")} tabIndex={0}><ResponsiveTable className="data-table" role="table">
          <thead>
            <tr>
              <th>{uiText("Institution")}</th>
              <th>{uiText("Name")}</th>
              <th>{uiText("Balance")}</th>
              <th>{uiText("Allocated")}</th>
              <th>{uiText("Free")}</th>
              <th>{uiText("Status")}</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((a) => (
              <tr key={a.id} role="row">
                <td role="cell" data-label={uiText("Institution")}><span translate="no">{a.institution}</span></td>
                <td role="cell" data-label={uiText("Name")} className="record-name">
                  <Link href={`/accounts/${a.id}`} className="hover:underline">
                    <span translate="no">{a.name}</span>
                  </Link>
                </td>
                <td role="cell" data-label={uiText("Balance")}>
                  {(() => {
                    const p = platformTotals.get(a.id);
                    const shown = p ? p.total : a.balance;
                    return (
                      <>
                        <AccountQuick canSend={accounts.length > 1} account={{ id: a.id, name: a.name, currency: a.currency, balance: a.balance }} className="underline decoration-dotted underline-offset-4">
                          <Money value={shown} currency={a.currency} />
                        </AccountQuick>
                        {investmentsEnabled && p && p.unrealizedPnl !== 0 && (
                          <span
                            className={
                              "account-balance-detail " + (p.unrealizedPnl > 0
                                ? "text-[var(--green)]"
                                : "text-[var(--red)]")
                            }
                          >
                            {" "}
                            ({p.unrealizedPnl > 0 ? "+" : "−"}
                            {Math.abs(p.unrealizedPnl).toFixed(2)})
                          </span>
                        )}
                        {investmentsEnabled && p && p.spot > 0 && (
                          <div className="account-balance-detail text-xs text-[var(--muted)]">
                            {p.equity.toFixed(2)}{uiText(" in positions + ")}{p.spot.toFixed(2)}{" "}{uiText("spot")}</div>
                        )}
                      </>
                    );
                  })()}
                </td>
                <td role="cell" data-label={uiText("Allocated")}>
                  <Money value={a.allocated} currency={a.currency} />
                </td>
                <td role="cell" data-label={uiText("Free")}>
                  <Money value={a.free} currency={a.currency} />
                </td>
                <td role="cell" data-label={uiText("Status")} className={STATE_COLOR[a.state]}>{banks.has(a.id) && a.state !== "OVERALLOCATED" ? <BankState {...banks.get(a.id)!} /> : a.state === "RECONCILED" ? uiText("Up to date") : a.state === "STALE" ? uiText("Needs review") : a.state === "OVERALLOCATED" ? uiText("Overallocated") : a.state}</td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable></div>
      </Section>

      <ConnectablePlatforms options={options}>
        <div id="add-account" className="scroll-mt-4">
        <Section title="Add account by hand" defaultOpen essential={accounts.length === 0} className="max-w-md">
          <RetryableForm action={submitAccountCreation}>
            <input
              aria-label={uiText("Institution (e.g. Trade Republic)")}
              name="institution"
              placeholder={uiText("Institution (e.g. Trade Republic)")}
              className="input"
              required
            />
            <input
              aria-label={uiText("Name (e.g. TR Cash)")}
              name="name"
              placeholder={uiText("Name (e.g. TR Cash)")}
              className="input"
              required
            />
            <select aria-label={uiText("Type")} name="accountType" className="input">
              <option value="bank">{uiText("Bank")}</option>
              {(investmentsEnabled) && <option value="broker">{uiText("Broker")}</option>}
              {(investmentsEnabled) && <option value="exchange">{uiText("Exchange")}</option>}
              <option value="cash">{uiText("Cash")}</option>
              <option value="other">{uiText("Other")}</option>
            </select>
            <div className="flex gap-2">
              <select aria-label={uiText("Currency")} name="currency" className="input">
                <option value="EUR">EUR</option>
                <option value="USD">USD</option>
              </select>
              {/* Required: an empty balance is not a zero one (manualBalance). */}
              <input
                aria-label={uiText("Balance today (0 if empty)")}
                name="balance"
                type="number"
                step="0.01"
                required
                placeholder={uiText("Balance today (0 if empty)")}
                className="input"
              />
            </div>

            {/* Without this, typing a broker's total into the balance and also
              recording the positions counts the same money twice. */}
            <BalanceMeaningField />

            <button type="submit" className="btn w-full">{uiText("Add")}</button>
          </RetryableForm>
        </Section>
        </div>
      </ConnectablePlatforms>

      {archived.length > 0 && (
        <Section title="Archived accounts" summary={uiText("{0} archived", { "0": archived.length })}>
          <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table">
            <thead>
              <tr>
                <th>{uiText("Institution")}</th>
                <th>{uiText("Name")}</th>
                <th>{uiText("Balance")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {archived.map((a) => (
                <tr key={a.id}>
                  <td><span translate="no">{a.institution}</span></td>
                  <td><Link href={`/accounts/${a.id}`} className="hover:underline"><span translate="no">{a.name}</span></Link></td>
                  <td>
                    <Money value={Number(a.balance)} currency={a.currency} />
                  </td>
                  <td>
                    <form action={unarchiveAccount}>
                      <input type="hidden" name="id" value={a.id} />
                      <button
                        type="submit"
                        className="text-xs text-[var(--accent-text)] hover:underline"
                      >{uiText("Use again")}</button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </ResponsiveTable></div>
        </Section>
      )}
    </div>
  );
}
