"use client";

import { useEffect, useId, useRef } from "react";
import { leaveDemo } from "@/actions/demo";
import OwnAccountButton from "./OwnAccountButton";
import { useText } from "./useText";

/**
 * On every page while the examples are open: these figures are invented.
 *
 * Sending any form, or pressing a button marked `data-changes`, is answered here
 * instead, before its own handler. The server refuses the change regardless
 * (db/client.ts), and a refusal of anything else (a switch, a drag) is answered
 * the same way, so what someone reads is a sentence and not a failure.
 */
export default function DemoNotice({ signedIn }: { signedIn: boolean }) {
  const uiText = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const say = () => { if (!dialog.current?.open) dialog.current?.showModal(); };
    const answer = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest("[data-demo-allowed]") || (event.type === "click" && !target?.closest("[data-changes]"))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      say();
    };
    const send = window.fetch;
    const watched: typeof fetch = async (input, init) => {
      const response = await send(input, init);
      if (response.status >= 500 && new Headers(init?.headers).has("next-action")) say();
      return response;
    };
    window.fetch = watched;
    window.addEventListener("submit", answer, true);
    window.addEventListener("click", answer, true);
    return () => {
      if (window.fetch === watched) window.fetch = send;
      window.removeEventListener("submit", answer, true);
      window.removeEventListener("click", answer, true);
    };
  }, []);

  return <>
    <div className="demo-notice" role="note" data-demo-allowed>
      <p><strong>{uiText("Sample data.")}</strong> {uiText("None of this is yours, and nothing is saved.")}</p>
      <form action={leaveDemo}><button type="submit">{uiText("Leave the examples")}</button></form>
    </div>
    <dialog ref={dialog} className="demo-dialog" aria-labelledby={titleId}>
      <h2 id={titleId} className="text-lg font-semibold">{uiText("These are only examples")}</h2>
      <p className="text-sm text-[var(--muted)]">{uiText("Nothing you enter here is saved. Your own money goes into your own account.")}</p>
      <OwnAccountButton signedIn={signedIn} />
      <button type="button" className="btn-secondary" onClick={() => dialog.current?.close()}>{uiText("Keep looking")}</button>
    </dialog>
  </>;
}
