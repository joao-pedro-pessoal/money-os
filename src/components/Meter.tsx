import { TONE_COLOR, type ProgressTone } from "./ProgressBars";

/**
 * How much of a limit is used, with a mark where today is. The figures are
 * always written beside it, so it is only a picture for a screen reader.
 */
export default function Meter({ percent, tone, mark, thin = false }: { percent: number; tone?: ProgressTone; mark?: number; thin?: boolean }) {
  return (
    <div className="meter" data-thin={thin || undefined} aria-hidden="true">
      <div style={{ width: `${Math.min(100, Math.max(0, percent))}%`, background: tone ? TONE_COLOR[tone] : undefined }} />
      {mark !== undefined && <span style={{ insetInlineStart: `${Math.min(100, Math.max(0, mark))}%` }} />}
    </div>
  );
}
