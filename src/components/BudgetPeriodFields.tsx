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
      <select name="period" aria-label={uiText("Period")} className="input" defaultValue="monthly" onChange={event => {
        if (!chosen && isPeriod(event.target.value)) setStart(naturalPeriodStart(event.target.value, today));
      }}>
        {PERIODS.map(period => <option key={period.value} value={period.value}>{uiText(period.label)}</option>)}
      </select>
      <input name="anchorDate" type="date" aria-label={uiText("Date")} className="input" value={start} onChange={event => {
        setStart(event.target.value);
        setChosen(true);
      }} />
    </>
  );
}
