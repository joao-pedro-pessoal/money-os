"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Long enough to read the line and reach the button. */
const UNDO_MS = 7000;

/**
 * Deleting with a way back, instead of a question beforehand.
 *
 * The row leaves the list at once and the record is deleted only when the offer
 * to undo ends: after a few seconds, on the next deletion, or on leaving the
 * page. So undoing restores everything exactly, tags and links included, because
 * nothing had been touched. The cost is that closing the app inside those
 * seconds can leave the entry in place, which is the safe way to fail.
 */
export function useUndoableDelete<T extends { id: string }>(commit: (row: T) => Promise<void>) {
  const [pending, setPending] = useState<T | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const waiting = useRef<{ row: T; timer: number } | null>(null);
  const commitNow = useRef(commit);
  useEffect(() => { commitNow.current = commit; });

  const show = useCallback((id: string) => setHidden(ids => new Set([...ids].filter(other => other !== id))), []);

  const settle = useCallback(async () => {
    const current = waiting.current;
    if (!current) return;
    waiting.current = null;
    window.clearTimeout(current.timer);
    setPending(null);
    try {
      await commitNow.current(current.row);
    } catch {
      show(current.row.id);
      setFailed(true);
    }
  }, [show]);

  const start = useCallback((row: T) => {
    waiting.current = { row, timer: window.setTimeout(settle, UNDO_MS) };
  }, [settle]);

  useEffect(() => {
    const leaving = () => { if (document.visibilityState === "hidden") void settle(); };
    document.addEventListener("visibilitychange", leaving);
    return () => {
      document.removeEventListener("visibilitychange", leaving);
      void settle();
    };
  }, [settle]);

  return {
    pending, hidden, failed,
    remove(row: T) {
      void settle();
      setFailed(false);
      setHidden(ids => new Set(ids).add(row.id));
      setPending(row);
      start(row);
    },
    undo() {
      const current = waiting.current;
      if (!current) return;
      waiting.current = null;
      window.clearTimeout(current.timer);
      setPending(null);
      show(current.row.id);
    },
    /** The clock stops while someone is on the button, by pointer or keyboard. */
    hold() { if (waiting.current) window.clearTimeout(waiting.current.timer); },
    release() { if (waiting.current) { window.clearTimeout(waiting.current.timer); start(waiting.current.row); } },
  };
}
