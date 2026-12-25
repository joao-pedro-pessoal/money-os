"use client";

import { useEffect, useRef, useState } from "react";

const contents = (form: HTMLFormElement) => JSON.stringify([...new FormData(form)].map(([name, value]) => [name, String(value)]));

/**
 * Save, on a page of many small forms: quiet until its own form differs from
 * what is saved, then the page's one gold button (docs/DESIGN.md, rule 13).
 * It always works; only its weight changes.
 */
export default function SaveButton({ children }: { children: React.ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const [changed, setChanged] = useState(false);

  useEffect(() => {
    const form = button.current?.form;
    if (!form) return;
    let saved = contents(form);
    // After React has written what the event changed.
    const compare = () => window.setTimeout(() => setChanged(contents(form) !== saved));
    // React resets a form once its action has finished: what is there now is what is saved.
    const settled = () => window.setTimeout(() => { saved = contents(form); setChanged(false); });
    form.addEventListener("input", compare);
    form.addEventListener("change", compare);
    form.addEventListener("reset", settled);
    return () => {
      form.removeEventListener("input", compare);
      form.removeEventListener("change", compare);
      form.removeEventListener("reset", settled);
    };
  }, []);

  return <button ref={button} type="submit" className={`${changed ? "btn" : "btn-secondary"} whitespace-nowrap`}>{children}</button>;
}
