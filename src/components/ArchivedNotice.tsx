"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { unarchiveAccount } from "@/actions/accounts";
import UndoToast from "./UndoToast";
import { useText } from "./useText";

/** The same time as undoing a deletion. */
const UNDO_MS = 7000;

/**
 * What happened to the account just archived, on the list it left, with the way
 * back. Archiving only turns the account off, so undoing turns it on again and
 * nothing has to be rebuilt.
 */
export default function ArchivedNotice({ id, name }: { id: string; name: string }) {
  const uiText = useText();
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  const timer = useRef(0);
  const undoing = useRef(false);

  // Out of the address too, so a reload does not announce it again.
  const close = useCallback(() => router.replace("/accounts", { scroll: false }), [router]);
  const hold = useCallback(() => window.clearTimeout(timer.current), []);
  const release = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!undoing.current) timer.current = window.setTimeout(close, UNDO_MS);
  }, [close]);
  useEffect(() => { release(); return hold; }, [release, hold]);

  async function undo() {
    if (undoing.current) return;
    undoing.current = true;
    hold();
    const form = new FormData();
    form.set("id", id);
    try {
      await unarchiveAccount(form);
      close();
    } catch {
      undoing.current = false;
      setFailed(true);
    }
  }

  return (
    <UndoToast title={uiText("“{name}” is no longer among your accounts", { name })} onUndo={undo} onHold={hold} onRelease={release}>
      {failed ? uiText("Could not bring the account back. Try again.") : uiText("Its history is kept, and it no longer counts in your totals.")}
    </UndoToast>
  );
}
