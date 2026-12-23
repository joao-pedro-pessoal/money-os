/**
 * What the owner's status page and its notices say about the service.
 *
 * Pure: no DB, no clock. Absence is kept apart from health throughout: "no
 * backup was ever recorded" and "the applied changes could not be read" are
 * neither good nor bad news, and are never shown as a tick.
 */

export type ServiceState = "ok" | "attention" | "unknown";

/** A route as the framework names it, reduced to its address pattern; null when it is not one. */
export function areaOf(routePath: string | undefined): string | null {
  if (!routePath || routePath.length > 200 || !/^[\w\-./[\]()@]+$/.test(routePath)) return null;
  const parts = routePath.split("/").filter(part => part && !/^\(.*\)$/.test(part) && !part.startsWith("@"));
  if (/^(page|route|layout|error|loading|template)$/.test(parts.at(-1) ?? "")) parts.pop();
  return `/${parts.join("/")}`;
}

export interface ServiceEvent { kind: string; area: string; count: number; lastAt: Date }

const DAY = 24 * 60 * 60 * 1000;

/** Failures of the last 24 hours, one line per page, the latest first. */
export function recentFailures(events: ServiceEvent[], now: Date): { total: number; areas: { area: string; count: number; lastAt: Date }[] } {
  const byArea = new Map<string, { area: string; count: number; lastAt: Date }>();
  for (const event of events) {
    if (event.kind !== "error" || now.getTime() - event.lastAt.getTime() > DAY) continue;
    const seen = byArea.get(event.area);
    byArea.set(event.area, {
      area: event.area,
      count: (seen?.count ?? 0) + event.count,
      lastAt: seen && seen.lastAt > event.lastAt ? seen.lastAt : event.lastAt,
    });
  }
  const areas = [...byArea.values()].sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
  return { total: areas.reduce((sum, a) => sum + a.count, 0), areas };
}

/** A daily copy is late after a day and a half: one hour's delay is not a missed day. */
export const BACKUP_LATE_AFTER_HOURS = 36;

export function backupState(events: ServiceEvent[], now: Date): { state: ServiceState; lastAt: Date | null } {
  const lastAt = events.filter(e => e.kind === "backup").reduce<Date | null>((last, e) => (last && last > e.lastAt ? last : e.lastAt), null);
  if (!lastAt) return { state: "unknown", lastAt: null };
  return { state: now.getTime() - lastAt.getTime() > BACKUP_LATE_AFTER_HOURS * 60 * 60 * 1000 ? "attention" : "ok", lastAt };
}

/** `applied` and `expected` are when the newest migration was generated, applied and in this version. */
export function databaseState(applied: number | null, expected: number): ServiceState {
  if (applied === null || !Number.isFinite(applied)) return "unknown";
  return applied >= expected ? "ok" : "attention";
}

export type ServiceNotices = { failures: boolean; backup: boolean };
export const DEFAULT_SERVICE_NOTICES: ServiceNotices = { failures: true, backup: true };

export function parseServiceNotices(value: string | null | undefined): ServiceNotices {
  try {
    const saved = JSON.parse(value ?? "{}") as Partial<ServiceNotices> | null;
    return { failures: saved?.failures !== false, backup: saved?.backup !== false };
  } catch { return DEFAULT_SERVICE_NOTICES; }
}
