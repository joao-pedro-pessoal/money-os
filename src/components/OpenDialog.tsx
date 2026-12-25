"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { useText } from "./useText";

/**
 * A form that waits behind a button instead of taking the top of its page.
 * With a `name`, `?form=<name>` in the address or a `money-os:open-form` event
 * opens it too, so another screen can lead straight to it.
 */
export default function OpenDialog({ label, title, name, className = "btn", children }: { label?: string; title: string; name?: string; className?: string; children: ReactNode }) {
  const uiText = useText();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const scrollBefore = useRef("");

  function open() {
    if (dialog.current?.open) return;
    scrollBefore.current = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.showModal();
  }
  const close = () => dialog.current?.close();

  useEffect(() => {
    const element = dialog.current;
    // A computer's form: on a phone the page has its own, and this one is not drawn.
    const drawn = () => window.matchMedia("(min-width: 768px)").matches;
    const url = new URL(window.location.href);
    if (name && url.searchParams.get("form") === name && drawn()) {
      url.searchParams.delete("form");
      window.history.replaceState(window.history.state, "", url);
      open();
    }
    const handle = (event: Event) => { if (name && (event as CustomEvent).detail === name && drawn()) open(); };
    window.addEventListener("money-os:open-form", handle);
    return () => {
      window.removeEventListener("money-os:open-form", handle);
      if (element?.open) document.body.style.overflow = scrollBefore.current;
    };
  }, [name]);

  return <>
    {label && <button type="button" className={className} onClick={open}>{uiText(label)}</button>}
    <dialog ref={dialog} className="quick-entry" aria-labelledby={id} onClose={() => { document.body.style.overflow = scrollBefore.current; }}>
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 id={id} className="text-lg font-semibold">{uiText(title)}</h2>
        <button type="button" className="icon-btn" aria-label={uiText("Close")} onClick={close}>×</button>
      </div>
      {children}
    </dialog>
  </>;
}
