"use client";

import SaveButton from "@/components/SaveButton";
import { useState } from "react";
import { useText } from "@/components/useText";
import { setHomeCardFigures } from "@/actions/settings";
import { HOME_CARD_FIGURES, HOME_CARD_LABELS, HOME_CARD_MAX, type HomeCardFigure } from "@/lib/dashboard/homeCard";

/** Which figures go under the total on Home's first card; three at most, as the phone has room for three. */
export default function HomeCardSettings({ chosen }: { chosen: HomeCardFigure[] }) {
  const uiText = useText();
  const [ticked, setTicked] = useState<HomeCardFigure[]>(chosen);
  const full = ticked.length >= HOME_CARD_MAX;
  return (
    <form action={setHomeCardFigures} className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {HOME_CARD_FIGURES.map((figure) => {
          const on = ticked.includes(figure);
          return (
            <label key={figure} className={`inline-flex items-center gap-2 min-h-11 rounded-lg border border-[var(--border)] px-3 text-sm ${!on && full ? "opacity-50" : ""}`}>
              <input type="checkbox" name="homeCard" value={figure} checked={on} disabled={!on && full}
                onChange={() => setTicked(on ? ticked.filter((id) => id !== figure) : [...ticked, figure])} />
              {uiText(HOME_CARD_LABELS[figure])}
            </label>
          );
        })}
      </div>
      <SaveButton>{uiText("Save")}</SaveButton>
    </form>
  );
}
