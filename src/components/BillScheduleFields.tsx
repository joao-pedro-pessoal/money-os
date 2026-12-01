"use client";

import { useState } from "react";
import { useText } from "./useText";

export default function BillScheduleFields({ today }: { today: string }) {
  const uiText = useText();
  const [cadence, setCadence] = useState("once");
  const [end, setEnd] = useState("");
  return (
    <>
      <label className="block text-xs">
        {uiText("First payment date")}
        <input type="date" name="nextChargeAt" className="input mt-1" defaultValue={today} required />
      </label>
      <label className="block text-xs">
        {uiText("Repeat")}
        <select name="cadence" className="input mt-1" value={cadence} onChange={event => setCadence(event.target.value)}>
          <option value="once">{uiText("One-off")}</option>
          <option value="monthly">{uiText("Monthly")}</option>
        </select>
      </label>
      {cadence === "monthly" && (
        <>
          <label className="block text-xs">
            {uiText("End")}
            <select className="input mt-1" value={end} onChange={event => setEnd(event.target.value)}>
              <option value="">{uiText("No end")}</option>
              <option value="count">{uiText("Number of payments")}</option>
              <option value="date">{uiText("End date")}</option>
            </select>
          </label>
          {end === "count" && (
            <label className="block text-xs">
              {uiText("Number of payments")}
              <input type="number" name="occurrences" className="input mt-1" min="1" step="1" required />
            </label>
          )}
          {end === "date" && (
            <label className="block text-xs">
              {uiText("End date")}
              <input type="date" name="endsOn" className="input mt-1" required />
            </label>
          )}
        </>
      )}
    </>
  );
}
