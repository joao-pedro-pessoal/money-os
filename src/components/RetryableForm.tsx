"use client";

import { useActionState, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { newQuickEntryId } from "@/lib/money/quickEntryId";
import { MANUAL_RETRY_MESSAGE, type ManualEntryResult } from "@/lib/money/manualRequest";
import { useText } from "./useText";

type Props = {
  /** For something done to one record once, like paying a bill: stays closed after saving. */
  once?: boolean;
  action: (form: FormData) => Promise<ManualEntryResult>;
  children: ReactNode;
  className?: string;
  fieldsClassName?: string;
  /** What the confirmation says, when "you can add another" is not the point. */
  savedMessage?: string;
};

export default function RetryableForm(props: Props) {
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState(false);
  const restart = useCallback((justSaved: boolean) => { setSaved(justSaved); setAttempt(n => n + 1); }, []);
  return <EntryAttempt key={attempt} {...props} justSaved={saved} restart={restart} />;
}

function EntryAttempt({action: save, children, className, fieldsClassName = "space-y-3", once = false, savedMessage = "Saved. You can add another.", justSaved, restart}: Props & {justSaved: boolean; restart: (justSaved: boolean) => void}) {
  const uiText = useText();
  const request = useRef("");
  const [dirty, setDirty] = useState(false);
  const [result, action, pending] = useActionState<ManualEntryResult, FormData>(async (_, form) => {
    let next: ManualEntryResult;
    try {
      request.current ||= newQuickEntryId();
      form.set("requestId",request.current);
      next = await save(form);
    } catch { next = {error:MANUAL_RETRY_MESSAGE}; }
    setDirty(false);
    return next;
  },{});
  // Saved: a clean form with the confirmation on top. The new attempt has its
  // own request id, and its empty required fields stop a second tap repeating it.
  const finished = Boolean(result.saved) && !once;
  useEffect(() => { if (finished) restart(true); }, [finished, restart]);
  // The button pressed is gone or far below; the confirmation takes its place.
  const confirmation = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (justSaved) confirmation.current?.focus(); }, [justSaved]);
  return <form action={action} className={className} onReset={event => event.preventDefault()} onChange={() => setDirty(true)} aria-busy={pending}>
    {justSaved && !pending && !result.error && <p ref={confirmation} role="status" tabIndex={-1} className="form-saved">✓ {uiText(savedMessage)}</p>}
    <fieldset disabled={pending || result.saved} className={fieldsClassName}>{children}</fieldset>
    {pending && <p role="status" className="text-xs mt-2">{uiText("Saving…")}</p>}
    {!pending && !dirty && result.error && <p role="alert" className="text-xs text-[var(--red)] mt-2">{uiText(result.error)}</p>}
    {result.saved && once && <>
      <p role="status" className="text-xs text-[var(--green)] mt-2">{uiText("Record saved.")}</p>
      <button type="button" className="btn-secondary w-full mt-2" onClick={() => restart(false)}>{uiText("Start another entry")}</button>
    </>}
  </form>;
}
