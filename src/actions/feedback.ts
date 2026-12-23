"use server";

import { headers } from "next/headers";
import { db } from "@/db/client";
import { feedbackMessages } from "@/db/schema";
import { ManualEntryError } from "@/lib/money/manualEntry";
import { deviceSummary, feedbackMessage, feedbackTopic } from "@/lib/operations/feedback";
import { claimManualRequest, manualEntryResult, manualRequestId } from "./manualRequest";
import { withWork, WorkLimitedError } from "./workGate";

/** Keeps a message for whoever runs the site. The device is read here, never taken from the form. */
export async function submitFeedback(form: FormData) {
  return manualEntryResult(async () => {
    const id = await manualRequestId(form);
    const topic = feedbackTopic(String(form.get("topic") ?? ""));
    const message = feedbackMessage(String(form.get("message") ?? ""));
    const device = form.get("device") === "on"
      ? deviceSummary((await headers()).get("user-agent"), process.env.VERCEL_GIT_COMMIT_SHA) : null;
    try {
      await withWork("feedback", () => db.transaction(async store => {
        const recordId = `${id}-feedback`;
        if (!(await claimManualRequest(store, id, "feedback:create", recordId, JSON.stringify([topic, message, device])))) return;
        await store.insert(feedbackMessages).values({ id: recordId, topic, message, device });
      }));
    } catch (error) {
      if (error instanceof WorkLimitedError) throw new ManualEntryError(error.message);
      throw error;
    }
  });
}
