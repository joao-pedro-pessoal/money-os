"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveAutomaticCharges } from "@/actions/subscriptionCharges";
import { UNREACHABLE } from "./bankTexts";
import Toggle from "./Toggle";
import { useText } from "./useText";

/** Whether charges are recorded by themselves, and which ones a bank is still to bring. */
export default function AutomaticCharges({ on, waiting }: { on: boolean; waiting: string[] }) {
  const uiText = useText();
  const router = useRouter();
  const [saving, setSaving] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);

  async function change(next: boolean) {
    setSaving(next); setFailed(false);
    try { await saveAutomaticCharges(next); router.refresh(); } catch { setFailed(true); }
    setSaving(null);
  }

  return (
    <div id="automatic" className="card p-4 space-y-2 scroll-mt-24">
      <Toggle label={uiText("Record the expense by itself on its day")} checked={saving ?? on} disabled={saving !== null} onChange={next => void change(next)}
        hint={uiText("If the expense is already there, it is not added again. Accounts read from a bank wait for the bank's movement.")} />
      {waiting.length > 0 && <p className="text-xs text-[var(--muted)]">{uiText("Waiting for the bank:")} <span translate="no">{waiting.join(", ")}</span></p>}
      {failed && <p role="alert" className="text-xs text-[var(--red)]">{uiText(UNREACHABLE)}</p>}
    </div>
  );
}
