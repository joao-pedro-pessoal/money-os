import { describe, expect, it } from "vitest";
import { downsample, movers, topPositions, topSlices } from "../summary";

describe("downsample", () => {
  const series = Array.from({ length: 100 }, (_, i) => ({ date: `d${i}`, value: i + 0.004 }));

  it("keeps a short series as it is, rounded to cents", () => {
    expect(downsample(series.slice(0, 3), 10)).toEqual([
      { date: "d0", value: 0 },
      { date: "d1", value: 1 },
      { date: "d2", value: 2 },
    ]);
  });

  it("never returns more than asked", () => {
    expect(downsample(series, 30)).toHaveLength(30);
  });

  it("keeps the first and the last point, so the line ends on today's figure", () => {
    const picked = downsample(series, 30);
    expect(picked[0].date).toBe("d0");
    expect(picked.at(-1)!.date).toBe("d99");
  });
});

describe("topSlices", () => {
  it("folds everything past the largest into Other", () => {
    expect(
      topSlices(
        [
          { name: "A", value: 10 },
          { name: "B", value: 50 },
          { name: "C", value: 5 },
          { name: "D", value: 1 },
        ],
        2
      )
    ).toEqual([
      { name: "B", value: 50 },
      { name: "A", value: 10 },
      { name: "Other", value: 6, other: true },
    ]);
  });

  it("leaves out empty and negative accounts", () => {
    expect(
      topSlices(
        [
          { name: "A", value: 0 },
          { name: "B", value: -20 },
          { name: "C", value: 3 },
        ],
        5
      )
    ).toEqual([{ name: "C", value: 3 }]);
  });

  it("has no Other when nothing is left over", () => {
    expect(topSlices([{ name: "A", value: 1 }], 1)).toEqual([{ name: "A", value: 1 }]);
  });
});

describe("topPositions", () => {
  it("lists the largest first and keeps an unmeasured result as null, not zero", () => {
    expect(
      topPositions(
        [
          { name: "Cash", value: 500, pnl: 0, measured: false },
          { name: "VWCE", value: 900, pnl: 42.456, measured: true },
          { name: "Tiny", value: 1, pnl: 0.1, measured: true },
          { name: "Gone", value: 0, pnl: 0, measured: true },
        ],
        2
      )
    ).toEqual([
      { name: "VWCE", value: 900, pnl: 42.46, percent: 4.95 },
      { name: "Cash", value: 500, pnl: null, percent: null },
    ]);
  });

  it("lists every position when no count is given", () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ name: `P${i}`, value: i + 1, pnl: 0, measured: true }));
    expect(topPositions(many)).toHaveLength(25);
  });
});

describe("movers", () => {
  const items = [
    { name: "Up", value: 150, pnl: 50, measured: true }, // +50%
    { name: "Slightly up", value: 110, pnl: 10, measured: true }, // +10%
    { name: "Down", value: 50, pnl: -50, measured: true }, // -50%
    { name: "Cash", value: 500, pnl: 0, measured: false },
    { name: "No cost", value: 10, pnl: 10, measured: true }, // cost 0
  ];

  it("ranks by return on cost and leaves out what has no measured cost", () => {
    expect(movers(items, 2)).toEqual({
      best: [
        { name: "Up", pnl: 50, percent: 50 },
        { name: "Slightly up", pnl: 10, percent: 10 },
      ],
      worst: [{ name: "Down", pnl: -50, percent: -50 }],
    });
  });

  it("never lists a position as both a winner and a loser", () => {
    const { best, worst } = movers([{ name: "Only", value: 90, pnl: -10, measured: true }], 3);
    expect(best).toEqual([]);
    expect(worst.map((m) => m.name)).toEqual(["Only"]);
  });
});
