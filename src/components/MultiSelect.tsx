"use client";

import { useText } from "@/components/useText";
import { NONE, toggled } from "@/lib/filters/multi";

/** Slides an opened list back inside the screen: a field near the edge is narrower than its list. */
function keepOnScreen(details: HTMLDetailsElement) {
  const list = details.querySelector<HTMLElement>("summary + div");
  if (!details.open || !list) return;
  list.style.translate = "";
  const { left, right } = list.getBoundingClientRect();
  const edge = document.documentElement.clientWidth - 8;
  const by = right > edge ? Math.max(edge - right, 8 - left) : left < 8 ? 8 - left : 0;
  if (by !== 0) list.style.translate = `${by}px 0`;
}

/**
 * A filter field that takes several values: a button that opens a list of
 * boxes. Nothing ticked means everything. Built on <details>, so it opens and
 * closes without script and a phone's back gesture is not involved.
 */
export default function MultiSelect({
  label,
  options,
  selected,
  onChange,
  render = (v) => v,
  noneLabel,
}: {
  label: string;
  options: readonly string[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  /** How a value reads on screen. */
  render?: (value: string) => string;
  /** Offers "none" as a choice — no playlist, no tag — with this wording. */
  noneLabel?: string;
}) {
  const uiText = useText();
  const all = noneLabel ? [...options, NONE] : [...options];
  const shown = (v: string) => (v === NONE ? uiText(noneLabel ?? "None") : render(v));
  const summary =
    selected.length === 0 ? uiText("All") : selected.length === 1 ? shown(selected[0]) : uiText("{0} chosen", { 0: selected.length });
  return (
    <div className="block min-w-0">
      <span className="text-xs text-[var(--muted)] block mb-1">{uiText(label ?? "")}</span>
      <details className="relative" onToggle={(e) => keepOnScreen(e.currentTarget)}>
        <summary
          className={`input input-narrow text-xs w-full cursor-pointer list-none truncate ${selected.length > 0 ? "text-[var(--accent-text)]" : ""}`}
          aria-label={`${uiText(label)}: ${summary}`}
        >
          <span translate="no">{summary}</span>
        </summary>
        <div className="absolute z-20 mt-1 w-64 max-w-[80vw] max-h-72 overflow-auto card p-2 space-y-1 shadow-lg">
          {all.length === 0 && <p className="text-xs text-[var(--muted)]">{uiText("Nothing to choose.")}</p>}
          {all.map((v) => (
            <label key={v} className="flex items-center gap-2 text-xs py-0.5">
              <input type="checkbox" checked={selected.includes(v)} onChange={() => onChange(toggled(selected, v))} />
              <span translate="no" className="break-all">
                {shown(v)}
              </span>
            </label>
          ))}
          {selected.length > 0 && (
            <button type="button" className="text-xs text-[var(--accent-text)] pt-1" onClick={() => onChange([])}>{uiText("Clear {0}", { 0: uiText(label) })}
            </button>
          )}
        </div>
      </details>
    </div>
  );
}
