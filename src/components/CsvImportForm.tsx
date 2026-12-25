"use client";
import { useInvestments } from "@/components/EditionContext";


import { useText } from "@/components/useText";
import ResponsiveTable from "@/components/ResponsiveTable";


import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getExistingKeys } from "@/actions/imports";
import { detectColumns, buildRows, summarize, type ColumnMapping, type ParsedRow } from "@/lib/csv";
import { looksLikeBrokerStatement } from "@/lib/csv/broker";
import { checkCanonicalHeader } from "@/lib/csv/prompt";
import { controlSums, reconcile } from "@/lib/csv/integrity";
import { boundedCsv } from "@/lib/csv/validation";
import { randomUuid } from "@/lib/money/quickEntryId";
import { transferText } from "@/lib/backup/text";
import { useLanguage } from "./LanguageContext";
import { transferRequest } from "./transferClient";

/**
 * Upload → map columns → preview → import (MVP_SPEC §7).
 *
 * Nothing is written until the preview has been seen, and the mapping is
 * guessed from the headers so the common case needs no work.
 */
export default function CsvImportForm({ accounts, maxBytes, maxRows }: { accounts: { id: string; name: string }[]; maxBytes: number; maxRows: number }) {
  const { language } = useLanguage();
  const router = useRouter();
  const feedback = transferText(language);
  const pending = useRef(false);
  const lastRequest = useRef({ payload: "", id: "" });
  const [problem, setProblem] = useState("");
  const [fileText, setFileText] = useState("");
  const investmentsEnabled = useInvestments();
  const uiText = useText();
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [raw, setRaw] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({ date: "" });
  const [existing, setExisting] = useState<string[]>([]);
  const [rowsInFile, setRowsInFile] = useState(0);
  const [adjustBalance, setAdjustBalance] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    created: number;
    net: number;
    categorised?: number;
  } | null>(null);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !accountId || pending.current) return;
    pending.current = true; setBusy(true); setProblem("");
    setRaw([]); setHeaders([]); setFileText(""); setResult(null);
    try {
      if (file.size > maxBytes) { setProblem(feedback.tooLarge); return; }
      const text = await file.text();
      const parsed = boundedCsv(text, maxBytes, maxRows);
      const cols = parsed.meta.fields ?? [];
      setRowsInFile(parsed.data.length);
      setFileName(file.name); setFileText(text); setHeaders(cols); setRaw(parsed.data);
      setMapping(detectColumns(cols));
      setExisting(await getExistingKeys(accountId));
      lastRequest.current = { payload: "", id: "" };
    } catch (error) { setProblem(error instanceof Error ? feedback.validation(error.message) : feedback.failed); }
    finally { pending.current = false; setBusy(false); }
  }

  const rows: ParsedRow[] = mapping.date ? buildRows(raw, mapping, existing) : [];
  const stats = summarize(rows);
  const categoryColumn = headers.find(h => h.trim().toLowerCase() === "category");

  // Catches the markdown fence an AI leaves around its answer, which otherwise
  // shows up as an unreadable first row and no obvious cause.
  const headerProblem = headers.length > 0 ? checkCanonicalHeader(headers.join(",")) : null;
  const fenceLeftIn = headers.some((h) => h.trim().startsWith("```"));

  /**
   * A broker export in the bank importer.
   *
   * This happened, with 219 rows: every buy became an expense, every sell and
   * dividend became income, the import reported success, and the portfolio
   * tables stayed empty because instruments were never stored. The file was
   * fine — it was in the wrong form on the right page.
   */
  const looksLikeBroker = looksLikeBrokerStatement(headers);

  // What the file said vs what the parser understood.
  const sums = controlSums(rows.map((r) => r.amount ?? NaN));
  const discrepancies =
    rows.length > 0
      ? reconcile({
          rowsInFile,
          rowsParsed: rows.length,
          duplicates: stats.duplicates,
          invalid: stats.invalid,
        })
      : [];

  async function doImport() {
    if (looksLikeBroker || pending.current) return;
    pending.current = true; setBusy(true); setProblem("");
    const payload = JSON.stringify({ accountId, fileName, text: fileText, mapping: JSON.stringify(mapping), adjustBalance });
    try {
      if (lastRequest.current.payload !== payload) lastRequest.current = { payload, id: randomUuid() };
      const res = await transferRequest("/api/import/bank", JSON.stringify({ ...JSON.parse(payload), requestId: lastRequest.current.id }), language);
      setResult({ created: res.created, net: res.net, categorised: res.categorised });
      setRaw([]); setHeaders([]); setFileName(""); setFileText("");
      router.refresh();
    } catch (error) { setProblem(`${error instanceof Error ? error.message : feedback.failed} ${feedback.retryImport}`); }
    finally { pending.current = false; setBusy(false); }
  }

  const columnSelect = (
    label: string,
    key: keyof ColumnMapping,
    optional = false
  ) => (
    <label className="text-xs block">
      <span className="text-[var(--muted)]">{uiText(label ?? "")}</span>
      <select
        className="input mt-1"
        disabled={busy}
        value={(mapping[key] as string) ?? ""}
        onChange={(e) => setMapping({ ...mapping, [key]: e.target.value || undefined })}
      >
        <option value="">{optional ? uiText("— none —") : uiText("— pick a column —")}</option>
        {headers.map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="space-y-4" aria-busy={busy}>
      {problem && <p role="alert" className="text-sm text-[var(--red)]">{problem}</p>}
      <select
        aria-label={uiText("Account")} className="input" value={accountId} disabled={busy} onChange={async e => {
        const id = e.target.value; setAccountId(id); setProblem(""); setBusy(true); pending.current = true;
        try { setExisting(await getExistingKeys(id)); } catch { setExisting([]); setProblem(feedback.failed); }
        finally { setBusy(false); pending.current = false; }
      }}>
        {accounts.map((a) => (
          <option translate="no" key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>

      <input aria-label={uiText("File")} type="file" accept=".csv,text/csv" onChange={handleFile} disabled={busy} className="input text-xs" />

      <p className="text-xs text-[var(--muted)]">{feedback.limit(maxBytes, maxRows)}</p>

      {result && (
        <div className="text-xs text-[var(--green)]">{uiText("Imported ")}{result.created}{uiText(" transactions (net ")}{result.net.toFixed(2)})
          {result.categorised !== undefined && result.categorised > 0 && (
            <> · {result.categorised}{uiText(" categorised automatically")}</>
          )}{uiText(". You can undo this below.")}</div>
      )}

      {/* The single most common failure when pasting an AI's answer. Naming it
          beats letting the first row show up as unreadable. */}
      {looksLikeBroker && (
        <div
          className="rounded-lg border p-3 text-xs space-y-1"
          style={{ borderColor: "var(--amber)" }}
        >
          <div style={{ color: "var(--amber)" }}>{uiText(investmentsEnabled ? "This looks like a broker export." : "This version accepts bank transactions only.")}</div>
          <p className="text-[var(--muted)] leading-snug">{uiText("It names instruments and quantities, which this importer cannot store. Imported here, every purchase becomes an expense and every sale and dividend becomes income — the rows land, the cash flow goes wrong, and nothing appears in your portfolio.")}</p>
          <p className="text-[var(--muted)] leading-snug" hidden={!investmentsEnabled}>{uiText("Use ")}<strong>{uiText("Import the broker statement instead")}</strong>{uiText(", higher up this page.")}</p>
        </div>
      )}

      {fenceLeftIn && (
        <div className="text-xs text-[var(--red)]">{uiText("This file still has the ``` fence the AI wrapped its answer in. Open it in a text editor, delete the first and last lines, and upload again.")}</div>
      )}

      {!fenceLeftIn && headerProblem && !headerProblem.ok && categoryColumn === undefined && (
        <div className="text-xs text-[var(--muted)]">{uiText("Not the app's own format — map the columns yourself below, or use the instruction above to convert the file first.")}</div>
      )}

      {headers.length > 0 && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {columnSelect("Date column", "date")}
            {mapping.debit || mapping.credit ? (
              <>
                {columnSelect("Money out (debit)", "debit", true)}
                {columnSelect("Money in (credit)", "credit", true)}
              </>
            ) : (
              columnSelect("Amount column", "amount")
            )}
            {columnSelect("Description", "description", true)}
            {columnSelect("Merchant", "merchant", true)}
          </div>

          <button
            type="button"
            className="text-xs text-[var(--accent-text)] hover:underline"
            onClick={() =>
              setMapping(
                mapping.debit || mapping.credit
                  ? { ...mapping, debit: undefined, credit: undefined, amount: "" }
                  : { ...mapping, amount: undefined, debit: "", credit: "" }
              )
            }
          >
            {mapping.debit || mapping.credit
              ? uiText("This file has one signed amount column instead")
              : uiText("This file has separate debit and credit columns")}
          </button>

          {mapping.date && rows.length > 0 && (
            <>
              {/* Proof the file arrived intact. A dropped row is invisible by
                  nature — you cannot notice the transaction that isn't there —
                  so the count and the two sides are shown before writing. */}
              {discrepancies.length > 0 && (
                <div className="space-y-1">
                  {discrepancies.map((d, i) => (
                    <div
                      key={i}
                      className="text-xs"
                      style={{ color: d.level === "warn" ? "var(--red)" : "var(--muted)" }}
                    >
                      {d.level === "warn" ? "⚠ " : ""}
                      {uiText(d.message ?? "")}
                    </div>
                  ))}
                </div>
              )}

              <div className="text-xs flex flex-wrap gap-x-4 gap-y-1">
                <span className="text-[var(--muted)]">
                  {rowsInFile}{uiText(" rows in file · out ")}{sums.debits.toFixed(2)}{uiText(" · in")}{" "}
                  {sums.credits.toFixed(2)}
                </span>
              </div>

              <div className="text-xs flex flex-wrap gap-x-4 gap-y-1">
                <span className="text-[var(--green)]">{stats.importable}{uiText(" to import")}</span>
                {stats.duplicates > 0 && (
                  <span className="text-[var(--amber)]">{stats.duplicates}{uiText(" duplicates (skipped)")}</span>
                )}
                {stats.invalid > 0 && (
                  <span className="text-[var(--red)]">{stats.invalid}{uiText(" unreadable (skipped)")}</span>
                )}
                <span className="text-[var(--muted)]">{uiText("net ")}{stats.net.toFixed(2)}</span>
              </div>

              <div className="overflow-x-auto max-h-72 overflow-y-auto border border-[var(--border)] rounded-lg">
                <div className="table-scroll" role="region" aria-label={uiText("Scrollable data table")} tabIndex={0}><ResponsiveTable className="data-table whitespace-nowrap text-xs">
                  <thead>
                    <tr>
                      <th>{uiText("Date")}</th>
                      <th>{uiText("Description")}</th>
                      <th className="text-right">{uiText("Amount")}</th>
                      <th>{uiText("Status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 200).map((r, i) => (
                      <tr key={i} style={r.problem || r.duplicate ? { opacity: 0.5 } : undefined}>
                        <td>{r.date ? r.date.toISOString().slice(0, 10) : "—"}</td>
                        <td className="max-w-[18rem] truncate"><span translate="no">{r.description || r.merchant}</span></td>
                        <td
                          className={`text-right ${
                            (r.amount ?? 0) >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"
                          }`}
                        >
                          {r.amount === null ? "—" : r.amount.toFixed(2)}
                        </td>
                        <td>
                          {r.problem ? (
                            <span className="text-[var(--red)]">{r.problem}</span>
                          ) : r.duplicate ? (
                            <span className="text-[var(--amber)]">{uiText("Duplicate")}</span>
                          ) : (
                            <span className="text-[var(--green)]">{uiText("OK")}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </ResponsiveTable></div>
              </div>
              {rows.length > 200 && (
                <div className="text-xs text-[var(--muted)]">{uiText("Showing the first 200 of ")}{rows.length}{uiText(" rows; all of them will be imported.")}</div>
              )}

              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={adjustBalance}
                  disabled={busy} onChange={(e) => setAdjustBalance(e.target.checked)}
                  className="mt-0.5"
                />
                <span className="text-[var(--muted)]">{uiText("Also add the net (")}{stats.net.toFixed(2)}{uiText(") to the account balance. Leave this off when importing past statements — the balance already includes those movements, and adding them again would count the same money twice.")}</span>
              </label>

              <button
                type="button"
                onClick={doImport}
                disabled={busy || stats.importable === 0 || looksLikeBroker}
                className="btn w-full"
                style={busy || stats.importable === 0 ? { opacity: 0.5 } : undefined}
              >
                {busy ? uiText("Importing…") : uiText("Import {0} transactions", { "0": stats.importable })}
              </button>
            </>
          )}

          {!mapping.date && (
            <div className="text-xs text-[var(--amber)]">{uiText("Pick which column holds the date to see a preview.")}</div>
          )}
        </>
      )}
    </div>
  );
}
