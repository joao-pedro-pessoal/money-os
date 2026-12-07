import { describe, expect, it } from "vitest";
import { HOME_CARD_DEFAULT, normalizeHomeCard, parseHomeCard } from "../homeCard";

describe("Home's first card", () => {
  it("shows accounts, available and owed until the person chooses", () => {
    expect(parseHomeCard(null)).toEqual(["accounts", "available", "owed"]);
    expect(parseHomeCard("")).toEqual(HOME_CARD_DEFAULT);
    expect(parseHomeCard("not json")).toEqual(HOME_CARD_DEFAULT);
    expect(parseHomeCard("{}")).toEqual(HOME_CARD_DEFAULT);
  });

  it("keeps a choice, in the card's order, known figures once, three at most", () => {
    expect(parseHomeCard(JSON.stringify(["owed", "coming"]))).toEqual(["coming", "owed"]);
    expect(parseHomeCard("[]")).toEqual([]);
    expect(normalizeHomeCard(["available", "available", "nonsense"])).toEqual(["available"]);
    expect(normalizeHomeCard(["owed", "coming", "reserved", "available", "accounts"])).toEqual(["accounts", "available", "reserved"]);
  });
});
