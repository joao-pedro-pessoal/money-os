// Internal server helper, deliberately not a callable "use server" module.
import { and, eq, lt, sql } from "drizzle-orm";
import { asUser, db } from "@/db/client";
import { OWNER_USER_ID, serviceEvents } from "@/db/schema";

/** Failures older than this are of no use to anyone and are not kept (see the privacy notice). */
const KEPT_DAYS = 30;

/** Notes that a page failed: its address pattern and the time, nothing about who or what. */
export async function recordServiceFailure(area: string): Promise<void> {
  await asUser(OWNER_USER_ID, async () => {
    await db.insert(serviceEvents)
      .values({ kind: "error", area, hour: sql`date_trunc('hour', now())`, lastAt: sql`now()` })
      .onConflictDoUpdate({
        target: [serviceEvents.userId, serviceEvents.kind, serviceEvents.area, serviceEvents.hour],
        set: { count: sql`${serviceEvents.count} + 1`, lastAt: sql`now()` },
      });
    await db.delete(serviceEvents).where(and(eq(serviceEvents.kind, "error"), lt(serviceEvents.lastAt, sql`now() - make_interval(days => ${KEPT_DAYS})`)));
  });
}
