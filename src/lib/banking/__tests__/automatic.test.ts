import { describe, expect, it } from "vitest";
import { DAILY_READINGS, endsSoon, onOpening, periodToRead, restingToday, type ConnectionState } from "../automatic";

const today = "2026-12-21", now = new Date("2026-12-21T12:00:00Z"), openedAt = new Date("2026-12-21T11:59:00Z");
const connection = (over: Partial<ConnectionState> = {}): ConnectionState => ({
  validUntil: new Date("2027-03-01T00:00:00Z"), startsOn: "2026-10-01", readThrough: "2026-12-20", waitingFrom: null,
  lastAttemptAt: new Date("2026-12-20T20:00:00Z"), attemptDay: "2026-12-20", attempts: 1, problem: null, ...over,
});
const at = (time: string) => ({ lastAttemptAt: new Date(`2026-12-21T${time}Z`), attemptDay: today });

describe("what opening the app does", () => {
  it.each([
    ["not looked at since it opened", {}, "read"],
    ["never looked at", { lastAttemptAt: null, attemptDay: null, attempts: 0 }, "read"],
    ["opened again minutes later", at("11:55:00"), "read"],
    ["already looked at since it opened", at("11:59:30"), "nothing"],
    ["the day's readings are spent", { ...at("11:00:00"), attempts: DAILY_READINGS }, "nothing"],
    ["they were spent yesterday", { attempts: DAILY_READINGS }, "read"],
    ["the bank said to wait", { ...at("11:00:00"), problem: "rate_limited" }, "nothing"],
    ["it said so yesterday", { problem: "rate_limited" }, "read"],
    ["the bank did not answer last time", { ...at("11:00:00"), problem: "unavailable" }, "read"],
    ["the authorisation ran out", { validUntil: now }, "remind"],
    ["the bank ended it", { problem: "authentication_required" }, "remind"],
    ["it ended, and was already said", { ...at("11:59:30"), problem: "expired" }, "nothing"],
  ] as const)("%s", (_name, over, expected) => {
    expect(onOpening(connection(over), now, today, openedAt)).toBe(expected);
  });
  it("looks again after an hour of staying open", () => {
    const open = new Date("2026-12-21T08:00:00Z");
    expect(onOpening(connection(at("11:01:00")), now, today, open)).toBe("nothing");
    expect(onOpening(connection(at("11:00:00")), now, today, open)).toBe("read");
  });
  it("warns in the last seven days, and not once it ended", () => {
    const left = (days: number, over = {}) => endsSoon(connection({ validUntil: new Date(now.getTime() + days * 86_400_000), ...over }), now);
    expect([left(7), left(6.99), left(0.01), left(0), left(-1)]).toEqual([false, true, true, false, false]);
    expect(left(3, { problem: "authentication_required" })).toBe(false);
    expect(left(3, { problem: "unavailable" })).toBe(true);
  });
  it("rests only for the day it was spent", () => {
    expect(restingToday(connection({ attemptDay: today, attempts: DAILY_READINGS }), today)).toBe(true);
    expect(restingToday(connection({ attemptDay: today, attempts: DAILY_READINGS }), "2026-12-22")).toBe(false);
  });
});

describe("the days asked for", () => {
  it("goes back two weeks before the last whole reading, for what the bank books late", () => {
    expect(periodToRead(connection(), today, 90)).toEqual({ from: "2026-12-07", to: today });
  });
  it("reaches what is still to decide, and never before the first day chosen", () => {
    expect(periodToRead(connection({ waitingFrom: "2026-11-02" }), today, 90)!.from).toBe("2026-11-02");
    expect(periodToRead(connection({ startsOn: "2026-12-18" }), today, 90)!.from).toBe("2026-12-18");
    expect(periodToRead(connection({ startsOn: "2026-12-18", waitingFrom: "2026-11-02" }), today, 90)!.from).toBe("2026-12-18");
  });
  it("stays within what the bank gives, and refuses when that leaves a hole", () => {
    expect(periodToRead(connection({ waitingFrom: "2026-10-02", readThrough: "2026-11-25" }), today, 30)!.from).toBe("2026-11-22");
    expect(periodToRead(connection({ readThrough: "2026-11-22" }), today, 30)!.from).toBe("2026-11-22");
    expect(periodToRead(connection({ readThrough: "2026-11-21" }), today, 30)).toBeNull();
    // Whatever was read last, no day between it and today is ever skipped.
    for (let back = 0; back < 120; back++) {
      const readThrough = new Date(now.getTime() - back * 86_400_000).toISOString().slice(0, 10);
      const period = periodToRead(connection({ readThrough, startsOn: "2026-01-01" }), today, 90);
      if (period) expect(period.from <= readThrough, readThrough).toBe(true); else expect(back).toBeGreaterThanOrEqual(90);
    }
  });
});
