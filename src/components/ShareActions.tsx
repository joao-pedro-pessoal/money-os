"use client";

import { useState, useSyncExternalStore } from "react";
import { copyText } from "./copyText";
import { useText } from "./useText";

const never = () => () => {};
/** The phone's own share sheet; missing on plain http and in most desktop browsers. */
const canShare = () => typeof navigator.share === "function";

export default function ShareActions({ address }: { address: string }) {
  const uiText = useText();
  const sheet = useSyncExternalStore(never, canShare, () => false);
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <div className="grid gap-3">
      {sheet && <button type="button" className="btn min-h-11" onClick={() => {
        // Closing the sheet without choosing rejects too: nothing to say about it.
        navigator.share({ title: "Money OS", url: address }).catch(() => {});
      }}>{uiText("Share the link")}</button>}
      <button type="button" className={`${sheet ? "btn-secondary" : "btn"} min-h-11`} onClick={async () => setCopied(await copyText(address))}>{uiText("Copy the link")}</button>
      <p role="status" className="text-sm text-center min-h-5">{copied === null ? "" : uiText(copied ? "Link copied." : "Could not copy. Select the address above.")}</p>
    </div>
  );
}
