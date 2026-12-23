import { ManualEntryError } from "@/lib/money/manualEntry";

export const FEEDBACK_TOPICS = [
  { value: "problem", label: "Something isn't working" },
  { value: "idea", label: "I have an idea" },
  { value: "question", label: "I didn't understand something" },
] as const;
export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number]["value"];
export const FEEDBACK_MAX = 2000;

export function feedbackTopic(value: string): FeedbackTopic {
  const topic = FEEDBACK_TOPICS.find(t => t.value === value);
  if (!topic) throw new ManualEntryError("Choose what your message is about.");
  return topic.value;
}

export function feedbackMessage(value: string): string {
  // Line breaks arrive as CRLF from a form; control characters are not text (and Postgres refuses NUL).
  const text = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim();
  if (!text) throw new ManualEntryError("Write your message before sending it.");
  if (text.length > FEEDBACK_MAX) throw new ManualEntryError("The message is too long. Keep it under 2000 characters.");
  return text;
}

/**
 * What the ticked box adds: where the app runs, the phone's model and the
 * site's version. Read from what the browser already sends, and reduced to
 * these words; the full string is not kept. A browser that hides the model
 * says "K", which is not a model.
 */
export function deviceSummary(userAgent: string | null, version: string | undefined): string | null {
  const agent = userAgent ?? "";
  const shell = /MoneyOSAndroid\//.test(agent) ? "Android app" : null;
  const android = /Android (\d+)[\d.]*;?\s*([^;)]*)/.exec(agent);
  const model = android?.[2].replace(/\s*Build\/.*$/, "").trim();
  const system = android ? `Android ${android[1]}`
    : /iPhone|iPad/.test(agent) ? "iPhone or iPad"
    : /Windows/.test(agent) ? "Windows"
    : /Mac OS X/.test(agent) ? "Mac"
    : /Linux/.test(agent) ? "Linux" : null;
  const parts = [
    shell, system,
    model && model !== "K" && model !== "Mobile" ? model.slice(0, 60) : null,
    version && /^[0-9a-f]{7,40}$/i.test(version) ? `version ${version.slice(0, 7)}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}
