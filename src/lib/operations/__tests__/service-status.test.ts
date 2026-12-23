import { describe, expect, it } from "vitest";
import { areaOf, backupState, databaseState, parseServiceNotices, recentFailures, type ServiceEvent } from "../serviceStatus";
import { serviceAlerts, shouldNotify } from "@/lib/alerts/rules";

const now = new Date("2026-12-23T12:00:00Z");
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
const failure = (area: string, hours: number, count = 1): ServiceEvent => ({ kind: "error", area, count, lastAt: ago(hours) });

describe("which page failed", () => {
  it("keeps the address pattern and drops the folders that are not in the address", () => {
    expect(areaOf("/(app)/accounts/[id]/page")).toBe("/accounts/[id]");
    expect(areaOf("/api/widget/route")).toBe("/api/widget");
    expect(areaOf("/(app)/page")).toBe("/");
  });
  it("refuses anything that could carry a value rather than a pattern", () => {
    expect(areaOf("/accounts?email=someone@example.com")).toBeNull();
    expect(areaOf("/a b")).toBeNull();
    expect(areaOf("")).toBeNull();
    expect(areaOf(undefined)).toBeNull();
    expect(areaOf(`/${"a".repeat(300)}`)).toBeNull();
  });
});

describe("failures of the last day", () => {
  it("adds a page's hours together and leaves out older ones and backups", () => {
    const result = recentFailures([
      failure("/reports", 3, 2), failure("/reports", 1), failure("/budgets", 2), failure("/old", 25),
      { kind: "backup", area: "service", count: 1, lastAt: ago(1) },
    ], now);
    expect(result.total).toBe(4);
    expect(result.areas).toEqual([
      { area: "/reports", count: 3, lastAt: ago(1) },
      { area: "/budgets", count: 1, lastAt: ago(2) },
    ]);
  });
});

describe("the backup", () => {
  const copy = (hours: number): ServiceEvent => ({ kind: "backup", area: "service", count: 1, lastAt: ago(hours) });
  it("is unknown, never fine, when none was recorded", () => {
    expect(backupState([failure("/", 1)], now)).toEqual({ state: "unknown", lastAt: null });
  });
  it("is late after a day and a half, judged by the newest one", () => {
    expect(backupState([copy(80), copy(35)], now).state).toBe("ok");
    expect(backupState([copy(37)], now)).toEqual({ state: "attention", lastAt: ago(37) });
  });
});

describe("the database's changes", () => {
  it("tells applied, missing and unreadable apart", () => {
    expect(databaseState(10, 10)).toBe("ok");
    expect(databaseState(9, 10)).toBe("attention");
    expect(databaseState(null, 10)).toBe("unknown");
    expect(databaseState(Number.NaN, 10)).toBe("unknown");
  });
});

describe("the owner's choice of notices", () => {
  it("is on until turned off, and survives a damaged value", () => {
    expect(parseServiceNotices(null)).toEqual({ failures: true, backup: true });
    expect(parseServiceNotices('{"failures":false}')).toEqual({ failures: false, backup: true });
    expect(parseServiceNotices("null")).toEqual({ failures: true, backup: true });
    expect(parseServiceNotices("{broken")).toEqual({ failures: true, backup: true });
  });
});

describe("notices in the bell", () => {
  const off = { failures: [], backup: null };
  it("keeps one identity per page and day, so the phone says it once", () => {
    const at = (iso: string) => serviceAlerts({ ...off, failures: [{ area: "/reports", lastAt: new Date(iso) }] })[0];
    expect(at("2026-12-23T08:00:00Z").id).toBe(at("2026-12-23T20:00:00Z").id);
    expect(at("2026-12-24T08:00:00Z").id).not.toBe(at("2026-12-23T08:00:00Z").id);
    expect(shouldNotify(at("2026-12-23T08:00:00Z"))).toBe(true);
  });
  it("speaks of a late backup, not of one that was never set up", () => {
    expect(serviceAlerts({ ...off, backup: { state: "attention", lastAt: ago(40) } })).toHaveLength(1);
    expect(serviceAlerts({ ...off, backup: { state: "unknown", lastAt: null } })).toEqual([]);
    expect(serviceAlerts({ ...off, backup: { state: "ok", lastAt: ago(1) } })).toEqual([]);
    expect(serviceAlerts(off)).toEqual([]);
  });
});
