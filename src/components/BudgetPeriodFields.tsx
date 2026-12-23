"use client";

import { useState } from "react";
import { isPeriod, naturalPeriodStart, PERIODS } from "@/lib/accounting/envelopes";
import { useText } from "./useText";

/** How long a budget lasts and the day it starts, which follows the period until a date is chosen. */
export default function BudgetPeriodFields({ today }: { today: string }) {
  const uiText = useText();
  const [start, setStart] = useState(() => naturalPeriodStart("monthly", today));
  const [chosen, setChosen] = useState(false);

  return (
    <>
      <label className="block text-xs text-[var(--muted)]">{uiText("Period")}
      <select name="period" className="input mt-1" defaultValue="monthly" onChange={event => {
        if (!chosen && isPeriod(event.target.value)) setStart(naturalPeriodStart(event.target.value, today));
      }}>
        {PERIODS.map(period => <option key={period.value} value={period.value}>{uiText(period.label)}</option>)}
      </select>
      </label>
      <label className="block text-xs text-[var(--muted)]">{uiText("Date")}
      <input name="anchorDate" type="date" className="input mt-1" value={start} onChange={event => {
        setStart(event.target.value);
        setChosen(true);
      }} />
      </label>
    </>
  );
}
