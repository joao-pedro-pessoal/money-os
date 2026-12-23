import { describe, expect, it } from "vitest";
import { isMonth, monthGrid, shiftMonth } from "../monthGrid";

describe("a month as a calendar draws it", () => {
  it("holds every day once, in order, with each under its own weekday", () => {
    for (let i = 0; i < 60; i++) {
      const month = shiftMonth("2024-01", i);
      const weeks = monthGrid(month);
      const days = weeks.flat().filter(day => day !== null);
      const [year, number] = month.split("-").map(Number);
      expect(days).toHaveLength(new Date(Date.UTC(year, number, 0)).getUTCDate());
      expect([...new Set(days)].sort()).toEqual(days);
      for (const week of weeks) {
        expect(week).toHaveLength(7);
        week.forEach((day, column) => { if (day) expect((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7).toBe(column); });
        expect(week.some(day => day)).toBe(true);
      }
    }
  });
  it("crosses the year in both directions", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
  });
  it("accepts only a real month from the address bar", () => {
    expect(isMonth("2026-12")).toBe(true);
    for (const value of [undefined, "", "2026-13", "2026-00", "2026-1", "0001-01", "2026-12-01", "2026-12'"]) expect(isMonth(value)).toBe(false);
  });
});
