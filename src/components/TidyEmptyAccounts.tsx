"use client";

import { useText } from "@/components/useText";
import { useState } from "react";

export interface RemovableAccount {
  id: string;
  name: string;
  institution: string;
}

/**
 * Clears out accounts that nothing points at.
 *
 * These are almost always left over from connection attempts: every failed API
 * key used to create a fresh account, so retrying Bybit three times left three
 * "Bybit" rows at zero. They're listed by name and ticked individually — a bulk
 * delete that doesn't show you what it's about to delete is not a good trade
 * for a financial app, even when the rows are provably empty.
 */
export default function TidyEmptyAccounts({
  removable,
  action,
}: {
  removable: RemovableAccount[];
  action: (formData: FormData) => void;
}) {
  const uiText = useText();
  const [selected, setSelected] = useState<Set<string>>(new Set(removable.map((a) => a.id)));

  if (removable.length === 0) return null;

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  return (
    <div className="card p-4" style={{ borderColor: "var(--amber)" }}>
      <div className="text-sm font-medium mb-1">
        {uiText(removable.length === 1 ? "{count} empty account" : "{count} empty accounts", { count: removable.length })}
      </div>
      <p className="text-xs text-[var(--muted)] mb-3 max-w-2xl">{uiText("No balance, no transactions, no positions, no connection — nothing in the app refers to these, so removing them changes no total and no chart. They usually appear when a connection fails and gets retried.")}</p>

      <form action={action} className="space-y-2">
        <ul className="text-sm space-y-1 mb-3">
          {removable.map((a) => (
            <li key={a.id}>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  name="accountId"
                  value={a.id}
                  checked={selected.has(a.id)}
                  onChange={() => toggle(a.id)}
                />
                <span><span translate="no">{a.name}</span></span>
                {a.institution !== a.name && (
                  <span className="text-xs text-[var(--muted)]"><span translate="no">{a.institution}</span></span>
                )}
              </label>
            </li>
          ))}
        </ul>

        <button
          type="submit"
          className="btn"
          disabled={selected.size === 0}
          style={selected.size === 0 ? { opacity: 0.5 } : undefined}
          onClick={(e) => {
            if (!confirm(uiText("Permanently remove {0} empty account(s)?", { 0: selected.size }))) e.preventDefault();
          }}
        >{uiText("Remove ")}{selected.size}{uiText(" selected")}</button>
      </form>
    </div>
  );
}
