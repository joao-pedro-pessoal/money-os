"use client";
import { useFormat } from "@/components/useFormat";

import { useText } from "@/components/useText";
import { useEffect, useRef, useState, useTransition } from "react";
import { useLanguage } from "./LanguageContext";
import { readText } from "@/lib/accounts/readText";

/**
 * Keeps connected platforms up to date without anyone clicking anything.
 *
 * Syncs once shortly after the app opens (if the data is older than
 * `staleMinutes`) and then on an interval while the tab stays open. Anything
 * unattended — syncing while the app is closed — still needs the scheduled
 * POST /api/sync route; a browser can't do that.
 */
export default function AutoSync({
  syncAction,
  lastSyncAt,
  staleMinutes = 5,
  intervalMinutes = 5,
}: {
  syncAction: () => Promise<void | { ok: boolean; error?: string }>;
  lastSyncAt: string | null;
  staleMinutes?: number;
  intervalMinutes?: number;
}) {
  const { locale: numberLocale } = useFormat();
  const uiText = useText();
  const { language } = useLanguage();
  const [isPending, startTransition] = useTransition();
  const [ranAt, setRanAt] = useState<Date | null>(null);
  const [failure, setFailure] = useState("");
  const inFlight = useRef(false);
  // Guards against React 18 double-mounting in dev firing two syncs.
  const started = useRef(false);

  useEffect(() => {
    const isStale = () => {
      if (!lastSyncAt) return true;
      const ageMinutes = (Date.now() - new Date(lastSyncAt).getTime()) / 60000;
      return ageMinutes >= staleMinutes;
    };

    const run = () => {
      // Don't waste a request on a tab sitting in the background.
      if (document.visibilityState !== "visible" || inFlight.current) return;
      inFlight.current = true;
      startTransition(async () => {
        try {
          const result = await syncAction();
          if (result && !result.ok) { setFailure(result.error ?? readText(language).syncFailed); return; }
          setFailure(""); setRanAt(new Date());
        } catch { setFailure(readText(language).syncFailed); }
        finally { inFlight.current = false; }
      });
    };

    if (!started.current) {
      started.current = true;
      if (isStale()) run();
    }

    const id = setInterval(run, intervalMinutes * 60_000);
    return () => clearInterval(id);
  }, [syncAction, lastSyncAt, staleMinutes, intervalMinutes, language]);

  return (
    <div className="text-xs text-[var(--muted)]">
      {isPending ? (
        <span className="text-[var(--accent-text)]">{uiText("Syncing…")}</span>
      ) : failure ? <span role="status">{failure}</span> : ranAt ? (
        <>{uiText("Auto-synced at ")}{ranAt.toLocaleTimeString(numberLocale)}{uiText(" · refreshes every ")}{intervalMinutes}{uiText(" min")}</>
      ) : (
        <>{uiText("Auto-syncs every ")}{intervalMinutes}{uiText(" min while this page is open")}</>
      )}
    </div>
  );
}
