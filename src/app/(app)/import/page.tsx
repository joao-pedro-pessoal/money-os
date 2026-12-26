import Link from "next/link";
import PhoneIcon from "@/components/PhoneIcon";
import { transferLimits } from "@/actions/transferConfig";
import { currentInvestments } from "@/actions/releaseEdition";
import { bankingAllowed, bankingHere } from "@/actions/bankingAccess";
import { currentLanguage } from "@/actions/language";
import { formatFor } from "@/lib/format";
import { textForRequest } from "@/actions/pageLanguage";
import ResponsiveTable from "@/components/ResponsiveTable";
import { listCategories } from "@/actions/transactions";
import { listAccountsWithState } from "@/actions/accounts";
import { getBaseCurrency } from "@/actions/settings";
import { listImports, undoImport } from "@/actions/imports";
import StatementPrompt from "@/components/StatementPrompt";
import CsvImportForm from "@/components/CsvImportForm";
import ConfirmSubmitButton from "@/components/ConfirmSubmitButton";
import Section from "@/components/Section";
import BrokerStatementForm from "@/components/BrokerStatementForm";
import { importBrokerStatement, getImportedStatements } from "@/actions/brokerImport";

async function Step({
  n,
  title,
  subtitle,
  children,
}: {
  n: number;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const uiText = await textForRequest();
  return (
    <section className="flex gap-4 ph-import-step" data-upload-step={n === 3 || undefined}>
      <div className="shrink-0 flex flex-col items-center ph-import-step-marker">
        <div
          className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold"
          style={{ background: "var(--accent)", color: "var(--accent-contrast)" }}
        >
          {n}
        </div>
        {/* The line makes the three steps read as one sequence rather than
            three unrelated cards. */}
        <div className="w-px flex-1 mt-2" style={{ background: "var(--border)" }} />
      </div>
      <div className="flex-1 pb-8 min-w-0">
        <h2 className="text-sm font-semibold">{uiText(title)}</h2>
        {subtitle && <p className="text-xs text-[var(--muted)] mt-1 max-w-2xl">{uiText(subtitle)}</p>}
        <div className="mt-3">{children}</div>
      </div>
    </section>
  );
}

/** A form action may not return a value, so the result is dropped here. */
async function importStatementAction(formData: FormData) {
  "use server";
  await importBrokerStatement(formData);
}

export default async function ImportPage() {
  const investmentsEnabled = await currentInvestments();
  const bankPreview = (await bankingAllowed()) ? await bankingHere() : null;
  const language = await currentLanguage();
  const { locale: numberLocale } = formatFor(language);
  const uiText = await textForRequest();
  const [categories, accounts, baseCurrency, importHistory, imported] = await Promise.all([
    listCategories(),
    listAccountsWithState(),
    getBaseCurrency(),
    listImports(),
    investmentsEnabled ? getImportedStatements() : [],
  ]);

  return (
    <div className="space-y-2 max-w-4xl ph-route ph-import">
      <div className="mb-6">
        <h1 className="text-lg font-semibold ph-route-title"><span className="phone-only ph-icon-box"><PhoneIcon name="import" /></span>{uiText("Import a statement")}</h1>
        <p className="text-xs text-[var(--muted)] mt-1 max-w-2xl">{uiText("Every bank writes a different file, and reading them directly needs an Open Banking licence. So instead of chasing formats, the app states one format and hands you an instruction that converts anything into it — your bank's CSV, text copied out of a PDF, even a table off the screen.")}</p>
      </div>

      {/* Only the owner of a private copy with banks turned on ever sees this. */}
      {bankPreview && (
        <Link href="/import/bank" className="card p-4 flex items-center justify-between gap-3">
          <span>
            <span className="block text-sm font-medium">{uiText("Banks")}</span>
            {bankPreview.environment !== "restricted" && <span className="block text-xs mt-1" style={{ color: "var(--amber)" }}>{bankPreview.provider === "fixture" ? uiText("Simulation · fictional data") : uiText("Test environment")}</span>}
          </span>
          <span aria-hidden className="text-[var(--muted)]">→</span>
        </Link>
      )}

      {/* A broker export is a different animal: it has trades, dividends,
          interest and — crucially — deposits, which the bank importer would
          flatten into anonymous income. It gets its own path. */}
      {investmentsEnabled && (<Section
        title="Investment account? Import the broker statement instead"
        summary={uiText("trades, dividends, interest and deposits")}
      >
        <p className="text-xs text-[var(--muted)] mb-3 max-w-2xl">{uiText("The steps below are for a bank statement, where every row is money in or out. A broker export also says what you bought, what was paid to you, and how much you deposited — and that last one is what makes it possible to tell a gain from a top-up. Nothing here is flattened into \"income\".")}</p>
        <BrokerStatementForm
          action={importStatementAction}
          accounts={accounts.map((a) => ({
            id: a.id,
            name: a.name,
            institution: a.institution,
          }))}
        />

        {/* Proof of what landed where.
            "I imported it and nothing happened" was impossible to diagnose from
            a screen that showed only a result — and the commonest cause is a
            broker export sent through the bank importer below, which stores
            transactions and no instruments at all. */}
        {imported.length > 0 ? (
          <div className="mt-4 pt-4 border-t border-[var(--border)]">
            <div className="text-xs font-medium mb-2">{uiText("Statements already imported")}</div>
            <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="w-full text-xs">
              <tbody>
                {imported.map((s) => (
                  <tr key={s.accountId} className="border-t border-[var(--border)] first:border-0">
                    <td className="py-1.5"><span translate="no">{s.accountName}</span></td>
                    <td className="py-1.5 text-[var(--muted)]">
                      {s.from} → {s.to}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{s.rows}{uiText(" rows")}</td>
                    <td className="py-1.5 text-right tabular-nums">
                      {s.instruments === 0 ? (
                        <span style={{ color: "var(--amber)" }}>{uiText("no instruments")}</span>
                      ) : (
                        uiText("{0} instrument{1}", { "0": s.instruments, "1": s.instruments === 1 ? "" : "s" })
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable></div>
            <p className="text-xs text-[var(--muted)] mt-2 leading-snug">{uiText("An account missing from this list has no broker statement, whatever else was imported for it. A statement with no instruments has no positions to rebuild — usually a cash or card export rather than the transaction one.")}</p>
          </div>
        ) : (
          <p className="text-xs text-[var(--muted)] mt-3">{uiText("No broker statement has been imported yet.")}</p>
        )}
      </Section>)}

      <Step
        n={1}
        title={uiText("Copy the instruction")}
        subtitle="It already knows your categories and your currency, so you don't have to explain anything."
      >
        <div className="space-y-3">
          <details className="card p-4">
            <summary className="cursor-pointer min-h-11 content-center text-sm font-medium">{uiText("Coming from another app?")}</summary>
            <div className="mt-2 space-y-3 text-xs leading-relaxed text-[var(--muted)]">
              <p>{uiText("Export one account and currency at a time. Choose the matching account in Money OS.")}</p>
              <ul className="space-y-2">
                {[
                  { name: "Mobills", href: "https://ajuda.mobills.com.br/artigo/360051811854-como-exportar-minhas-transacoes-do-mobills.html",
                    instruction: "Export transactions for the period you need and choose the spreadsheet format." },
                  { name: "Money Manager", href: "https://help.realbyteapps.com/hc/en-us/articles/360046150874-Home-tab",
                    instruction: "Use the Excel export from the Transactions tab." },
                  { name: "Excel", href: "https://support.microsoft.com/en-us/excel/save-a-workbook-to-text-format-txt-or-csv",
                    instruction: "Save the movement sheet as CSV UTF-8. Export each relevant sheet separately." },
                ].map(source => (
                  <li key={source.name}>
                    <a href={source.href} target="_blank" rel="noreferrer" translate="no"
                      className="font-medium text-[var(--accent-text)] underline">{source.name}</a>
                    {" · "}{uiText(source.instruction)}
                  </li>
                ))}
              </ul>
              <p>{uiText("Keep completed income and expenses. Record transfers between your own accounts separately in Money OS.")}</p>
              <p>{uiText("Use the instruction below to convert the file, or upload a CSV and match its columns by hand.")}</p>
              <p>{uiText("Compare movement counts and income and expense totals with the original before importing.")}</p>
            </div>
          </details>
          <StatementPrompt
            categories={categories.map((c) => c.name)}
            currency={baseCurrency}
            defaultOpen
          />
        </div>
      </Step>

      <Step
        n={2}
        title={uiText("Paste it into any AI, along with your statement")}
        subtitle="Then save the answer as a .csv file. If it came wrapped in ``` fences, delete those two lines."
      >
        <div className="card p-4 text-xs text-[var(--muted)] space-y-2">
          <p>{uiText("Nothing is sent anywhere by this app — you do the copying. But it is still your bank data going to a third party, so decide that deliberately.")}{" "}
            <span className="text-[var(--amber)]">{uiText("Removing account numbers first costs nothing.")}</span>
          </p>
          <p>{uiText("If you'd rather not, skip this step entirely: upload your bank's own CSV below and map the columns by hand.")}</p>
        </div>
      </Step>

      <Step
        n={3}
        title={uiText("Upload it")}
        subtitle="You'll see every row and what will happen to it before anything is written."
      >
        <div className="card p-4">
          {/* Every imported row lands in an account; without one the form would
              offer an empty list and fail only after the file was read. */}
          {accounts.length === 0
            ? <p className="text-sm text-[var(--muted)]">{uiText("Imported transactions go into one of your accounts. Add the account this statement belongs to first.")}{" "}
                <Link href="/accounts#add-account" className="text-[var(--accent-text)]">{uiText("Add account")}</Link></p>
            : <CsvImportForm maxBytes={transferLimits().csvBytes} maxRows={transferLimits().csvRows} accounts={accounts.map((a) => ({ id: a.id, name: a.name }))} />}
        </div>
      </Step>

      {importHistory.length > 0 && (
        <div className="card p-4 ml-11 ph-import-history">
          <div className="text-sm font-medium mb-1">{uiText("Past imports")}</div>
          <p className="text-xs text-[var(--muted)] mb-3">{uiText("Undo removes every transaction that came from that file. This is why the import is recorded at all — a bad mapping shouldn't mean deleting rows by hand.")}</p>
          <div className="overflow-x-auto">
            <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table whitespace-nowrap text-xs">
              <thead>
                <tr>
                  <th>{uiText("When")}</th>
                  <th>{uiText("File")}</th>
                  <th>{uiText("Account")}</th>
                  <th className="text-right">{uiText("Rows")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {importHistory.map((i) => (
                  <tr key={i.id}>
                    <td>{new Date(i.createdAt).toLocaleString(numberLocale)}</td>
                    <td className="max-w-[14rem] truncate">{i.fileName}</td>
                    <td><span translate="no">{i.accountName}</span></td>
                    <td className="text-right">{i.rowsImported}</td>
                    <td className="text-right">
                      <form action={undoImport}>
                        <input type="hidden" name="importId" value={i.id} />
                        {i.fromBank
                          ? <ConfirmSubmitButton label={uiText("Undo")} confirmMessage={uiText("Remove the movements imported from {name}? Any you changed since then stay.", { name: i.fileName })} />
                          : <ConfirmSubmitButton label={uiText("Undo")} confirmMessage={`Remove the ${i.rowsImported} transactions imported from "${i.fileName}"?`} />}
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </ResponsiveTable></div>
          </div>
        </div>
      )}
    </div>
  );
}
