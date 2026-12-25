"use client";

import { useState, useSyncExternalStore } from "react";
import { useText } from "./useText";

/** What the Android app exposes to its own pages. Absent in a browser and in apps before 0.11.0. */
type AndroidBridge = {
  widgetAmountsHidden?: () => boolean;
  setWidgetAmountsHidden?: (hidden: boolean) => void;
};

function bridge() {
  return (window as typeof window & { MoneyOSAndroid?: AndroidBridge }).MoneyOSAndroid;
}

// The native bridge is there before the page runs and never leaves.
const subscribe = () => () => {};
const availableInApp = () => typeof bridge()?.setWidgetAmountsHidden === "function";
const hiddenInApp = () => Boolean(bridge()?.widgetAmountsHidden?.());
const onServer = () => false;

/** Hides the amounts in every home-screen widget and in the quick settings tile. Kept on this phone only. */
export default function PhoneWidgetSettings() {
  const uiText = useText();
  const available = useSyncExternalStore(subscribe, availableInApp, onServer);
  const saved = useSyncExternalStore(subscribe, hiddenInApp, onServer);
  const [chosen, setChosen] = useState<boolean | null>(null);
  if (!available) return null;

  return (
    <div className="card p-4 space-y-3">
      <div>
        <h2 className="text-sm font-medium">{uiText("Amounts in widgets")}</h2>
        <p className="text-xs text-[var(--muted)] mt-1 max-w-xl">
          {uiText("Hide them from anyone who sees your home screen. They stay visible inside the app.")}
        </p>
      </div>
      <label className="flex items-center gap-3 text-sm min-h-11">
        <input
          type="checkbox"
          checked={chosen ?? saved}
          onChange={(event) => {
            bridge()?.setWidgetAmountsHidden?.(event.target.checked);
            // What the app kept, not what was asked for.
            setChosen(hiddenInApp());
          }}
        />
        {uiText("Hide amounts in widgets")}
      </label>
    </div>
  );
}
