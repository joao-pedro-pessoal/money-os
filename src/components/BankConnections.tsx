"use client";

import type { BankConnectionView } from "@/actions/banking";
import { DAILY_READINGS } from "@/lib/banking/automatic";
import { PROBLEMS } from "./bankTexts";
import { useText } from "./useText";

/** The accounts read by themselves: how fresh each one is and what it needs. */
export default function BankConnections({ connections, busy, day, locale, open, disconnect }: {
  connections: BankConnectionView[]; busy: boolean; day: (value: string) => string; locale: string;
  open: (id: string) => void; disconnect: (id: string) => void;
}) {
  const uiText = useText();
  return connections.map(c => {
    const ended = c.problem === "expired" || c.problem === "authentication_required";
    return (
      <div key={c.id} className="card p-4 space-y-3">
        <div className="text-xs space-y-1">
          <h2 className="text-sm font-semibold" translate="no">{c.institution} → {c.account}</h2>
          <p className="text-[var(--muted)]">{uiText("Read every time you open Money OS.")}{" "}
            {c.lastReadAt && uiText("Last read: {time}", { time: new Date(c.lastReadAt).toLocaleString(locale) })}</p>
          {c.waiting > 0 && <p className="text-[var(--amber)]">{uiText("Waiting for you to decide: {count}", { count: c.waiting })}</p>}
          {c.problem ? <p className="text-[var(--amber)]">{uiText(PROBLEMS[c.problem])}</p>
            : c.resting && <p className="text-[var(--muted)]">{uiText("Already read {count} times today, the most banks allow by itself. It continues tomorrow.", { count: DAILY_READINGS })}</p>}
          {!ended && <p className="text-[var(--muted)]">{uiText("Reading allowed until {date}", { date: day(c.validUntil) })}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {!ended && <button type="button" className="btn" disabled={busy} onClick={() => open(c.id)}>{busy ? uiText("Please wait…") : c.waiting > 0 ? uiText("Decide now") : uiText("Read now")}</button>}
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => disconnect(c.id)}>{uiText("Disconnect")}</button>
        </div>
      </div>
    );
  });
}
