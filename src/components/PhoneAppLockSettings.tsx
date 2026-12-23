"use client";

import { useSyncExternalStore } from "react";
import { useText } from "./useText";

function bridge() {
  return (window as typeof window & { MoneyOSAppLock?: { postMessage: (command: string) => void } }).MoneyOSAppLock;
}

// The native bridge is injected at the beginning of each document.
const subscribe = () => () => {};
const availableInBrowser = () => typeof bridge()?.postMessage === "function";
const availableOnServer = () => false;

export default function PhoneAppLockSettings() {
  const uiText = useText();
  const available = useSyncExternalStore(subscribe, availableInBrowser, availableOnServer);
  if (!available) return null;

  return (
    <div className="card p-4 space-y-3">
      <h2 className="text-sm font-medium">{uiText("App lock")}</h2>
      <p className="text-xs text-[var(--muted)]">{uiText("Require Android authentication when opening Money OS.")}</p>
      <button type="button" className="btn-secondary min-h-11" onClick={() => bridge()?.postMessage("settings")}>
        {uiText("App lock")}
      </button>
    </div>
  );
}
