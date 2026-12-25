import { describe, expect, it } from "vitest";
import { deviceSummary, feedbackMessage, feedbackTopic, FEEDBACK_MAX } from "../feedback";

describe("a message to whoever runs the site", () => {
  it("keeps the person's own lines and drops what is not text", () => {
    expect(feedbackMessage("  One\r\ntwo\u0000\u0007\n")).toBe("One\ntwo");
  });
  it("refuses an empty message, one that is too long and an unknown topic", () => {
    expect(() => feedbackMessage(" \n ")).toThrow("Write your message");
    expect(() => feedbackMessage("a".repeat(FEEDBACK_MAX + 1))).toThrow("too long");
    expect(feedbackMessage("a".repeat(FEEDBACK_MAX))).toHaveLength(FEEDBACK_MAX);
    expect(() => feedbackTopic("other")).toThrow("Choose what");
    expect(feedbackTopic("idea")).toBe("idea");
  });
});

describe("what the ticked box adds", () => {
  const version = "003c6de1234567890";
  it("names the system, the model and the version, and nothing else of the browser's string", () => {
    expect(deviceSummary("Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP4A.250105.002; wv) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 MoneyOSAndroid/0.1", version))
      .toBe("Android app · Android 15 · Pixel 9 · version 003c6de");
  });
  it("does not call a hidden model a model", () => {
    expect(deviceSummary("Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/131.0 Mobile", undefined)).toBe("Android 10");
  });
  it("covers a computer, an iPhone and nothing at all", () => {
    expect(deviceSummary("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", "not a version")).toBe("Windows");
    expect(deviceSummary("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", undefined)).toBe("iPhone or iPad");
    expect(deviceSummary(null, undefined)).toBeNull();
  });
});
