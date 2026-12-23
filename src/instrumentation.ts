import type { Instrumentation } from "next";
import { serverErrorEvent } from "@/lib/operations/serverError";
import { areaOf } from "@/lib/operations/serviceStatus";

/** Sanitized operational event; no headers, URL, body, message, stack or user id. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  console.error(JSON.stringify({ at: new Date().toISOString(), ...serverErrorEvent(error, request.method, context.routeType) }));
  // The owner's status page reads this. With the database itself down there is
  // nowhere to write it, and the line above is all that remains.
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const area = areaOf(context.routePath);
  if (!area) return;
  try {
    const { recordServiceFailure } = await import("@/actions/serviceEvents");
    await recordServiceFailure(area);
  } catch { console.error("service_event_not_recorded"); }
};
