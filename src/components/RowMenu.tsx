"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * "···": what can be done to one row, out of the way until asked for.
 *
 * The browser's own popover, so a click outside or Escape closes it, focus
 * returns to the button, and it draws above a table that scrolls sideways
 * instead of being cut by it. It is placed from the button each time it opens.
 */
export default function RowMenu({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  function place() {
    if (!button.current || !panel.current) return;
    const at = button.current.getBoundingClientRect();
    const below = window.innerHeight - at.bottom > (wide ? 360 : 120);
    const rtl = getComputedStyle(button.current).direction === "rtl";
    Object.assign(panel.current.style, {
      top: below ? `${at.bottom + 4}px` : "auto",
      bottom: below ? "auto" : `${window.innerHeight - at.top + 4}px`,
      left: rtl ? `${Math.max(8, at.left)}px` : "auto",
      right: rtl ? "auto" : `${Math.max(8, window.innerWidth - at.right)}px`,
    });
  }

  // The row can move under an open menu; the menu goes with it.
  useEffect(() => {
    const follow = () => { if (panel.current?.matches(":popover-open")) place(); };
    window.addEventListener("scroll", follow, { capture: true, passive: true });
    window.addEventListener("resize", follow);
    return () => {
      window.removeEventListener("scroll", follow, { capture: true });
      window.removeEventListener("resize", follow);
    };
  });

  return <>
    <button ref={button} type="button" className="row-menu-button" aria-label={label} title={label} popoverTarget={id}><span aria-hidden="true">···</span></button>
    <div ref={panel} id={id} popover="auto" className="row-menu" data-wide={wide || undefined} onBeforeToggle={event => { if (event.newState === "open") place(); }}>{children}</div>
  </>;
}
