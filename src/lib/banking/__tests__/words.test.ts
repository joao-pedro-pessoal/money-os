import { describe, expect, it } from "vitest";
import { bankAccountName, bankDates, bankInitials, findBanks } from "../words";

const banks = ["Banco BPI", "Caixa Geral de Depósitos", "Crédito Agrícola", "Millennium bcp"].map(name => ({ name }));
const found = (typed: string) => findBanks(banks, typed).map(b => b.name);

describe("finding a bank by its name", () => {
  it("takes what people type: no accents, any capitals, any order", () => {
    expect(found("credito")).toEqual(["Crédito Agrícola"]);
    expect(found("DEPÓSITOS caixa")).toEqual(["Caixa Geral de Depósitos"]);
    expect(found("  bcp ")).toEqual(["Millennium bcp"]);
  });
  it("needs every word, and shows them all when nothing was typed", () => {
    expect([found("caixa bpi"), found("   ").length]).toEqual([[], 4]);
  });
});

describe("how a bank is written", () => {
  it("has two letters in place of a logo", () => {
    expect(["Banco BPI", "Millennium bcp", "ActivoBank", "Caixa Geral de Depósitos", "N26", "É", "  ", "«Mock» ASPSP"].map(bankInitials)).toEqual(["BB", "MB", "AC", "CG", "N2", "É", "", "MA"]);
  });
  it("names an account by the end of its number, when there is one", () => {
    expect([bankAccountName("Banco", "0154"), bankAccountName("Banco", "")]).toEqual(["Banco ••••\u00a00154", "Banco"]);
  });
});

describe("days and times", () => {
  const now = new Date(2026, 11, 25, 9, 30), text = (source: string, values = {}) => Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), source);
  const dates = bankDates(text, "en-GB", now);
  it("a calendar day is the same day everywhere, with the year only when it is another", () => {
    expect([dates.day("2026-12-01"), dates.day("2027-03-24T23:59:59.000Z")]).toEqual(["1 December", "24 March 2027"]);
  });
  it("a moment of today says so, and another says its day", () => {
    expect(dates.moment(new Date(2026, 11, 25, 6, 5).toISOString())).toBe("today at 06:05");
    expect(dates.moment(new Date(2026, 11, 24, 23, 59).toISOString())).toBe("24 December, 23:59");
    expect(dates.moment(new Date(2025, 11, 25, 9, 30).toISOString())).toBe("25 December 2025, 09:30");
  });
});
