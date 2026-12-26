import { describe, expect, it } from "vitest";
import { LEGAL_KINDS, legalDocument, operatorFrom, updatedOn, type LegalDocument } from "../documents";
import { LANGUAGES } from "@/lib/i18n/languages";
import { messagesFor } from "@/lib/i18n/messages";

const someone = { name: "Ana Exemplo", email: "privacy@example.org" };
const nobody = { name: null, email: null };
const all = (doc: LegalDocument) => [doc.title, doc.intro, ...doc.sections.flatMap((s) => [s.heading, ...s.paragraphs])].join("\n");

describe("who runs the site", () => {
  it("is read from the environment, trimmed, with an email that is one", () => {
    expect(operatorFrom({ OPERATOR_NAME: "  Ana  ", CONTACT_EMAIL: " a@b.pt " })).toEqual({ name: "Ana", email: "a@b.pt" });
    expect(operatorFrom({})).toEqual(nobody);
    expect(operatorFrom({ OPERATOR_NAME: "", CONTACT_EMAIL: "   " })).toEqual(nobody);
    expect(operatorFrom({ CONTACT_EMAIL: "not an address" }).email).toBeNull();
  });

  it("is named, with the address to write to, on every page that needs one", () => {
    for (const { code } of LANGUAGES) {
      expect(all(legalDocument("privacy", code, someone))).toContain("Ana Exemplo");
      for (const kind of LEGAL_KINDS) expect(all(legalDocument(kind, code, someone))).toContain("privacy@example.org");
    }
  });

  it("still says where to write when no address is set, and invents none", () => {
    for (const { code } of LANGUAGES) {
      for (const kind of LEGAL_KINDS) {
        const text = all(legalDocument(kind, code, nobody));
        expect(text).toContain("Google Play");
        expect(text).not.toMatch(/[^\s@()]+@[^\s@()]+\.[a-z]{2,}/);
      }
    }
  });
});

describe("the two languages", () => {
  it("preserves structure, links and literal identity in all 15 languages", () => {
    for (const { code } of LANGUAGES) {
      for (const kind of LEGAL_KINDS) {
        const doc = legalDocument(kind, code, someone);
        expect(doc.sections.map(section => section.paragraphs.length)).toEqual(
          legalDocument(kind, "en", someone).sections.map(section => section.paragraphs.length)
        );
        expect(all(doc)).not.toMatch(/\{(?:operatorName|operatorEmail|settings|account|yourData|deleteAccount|forgot)\}|ZXQ/);
      }
      expect(all(legalDocument("privacy", code, someone))).toContain("https://www.cnpd.pt");
      expect(all(legalDocument("privacy", code, { name: "A $& {operatorEmail}", email: "literal@example.org" }))).toContain("A $& {operatorEmail}");
    }
  });
  it("say the same things, section for section and paragraph for paragraph", () => {
    for (const kind of LEGAL_KINDS) {
      const shape = (code: "en" | "pt") => legalDocument(kind, code, someone).sections.map((s) => s.paragraphs.length);
      expect(shape("pt")).toEqual(shape("en"));
    }
  });

  it("put each paragraph in the same place, so a reader switching language finds it", () => {
    for (const kind of LEGAL_KINDS) {
      const lead = (code: "en" | "pt") =>
        legalDocument(kind, code, someone).sections.map((s) => s.paragraphs.map((p) => /^\*\*[^*]+:\*\*/.test(p)));
      expect(lead("pt")).toEqual(lead("en"));
    }
    const where = (code: "en" | "pt", word: string) =>
      legalDocument("privacy", code, someone).sections.flatMap((s) => s.paragraphs).findIndex((p) => p.includes(word));
    expect(where("pt", "Widgets Android")).toBe(where("en", "Android widgets"));
  });

  it("date the text in each language's own way", () => {
    expect(updatedOn("en")).toMatch(/^\d{1,2} [A-Z][a-z]+ \d{4}$/);
    expect(updatedOn("pt")).toMatch(/^\d{1,2} de [a-zç]+ de \d{4}$/);
  });
});

describe("what the pages claim", () => {
  // docs/LEGAL_SECURITY_CHECKLIST.md: never claim these.
  const NEVER = [/completely safe/i, /fraud-proof/i, /real-time/i, /fully accurate/i, /100 ?%/, /totalmente segur/i, /à prova de fraude/i, /tempo real/i];

  it("discloses registration bot checks and technical security cookies in every language", () => {
    for (const { code } of LANGUAGES) {
      expect(all(legalDocument("privacy", code, someone))).toContain("BotID");
    }
    expect(all(legalDocument("privacy", "en", someone))).toContain("necessary security cookies");
    expect(all(legalDocument("privacy", "pt", someone))).toContain("cookies de segurança necessários");
  });

  it("never promise what no service can", () => {
    for (const { code } of LANGUAGES) {
      for (const kind of LEGAL_KINDS) {
        const text = all(legalDocument(kind, code, someone));
        for (const claim of NEVER) expect(text).not.toMatch(claim);
      }
    }
  });

  it("say plainly that the app moves no money and gives no advice", () => {
    expect(all(legalDocument("terms", "en", someone))).toMatch(/cannot buy, sell, transfer or withdraw/);
    expect(all(legalDocument("terms", "pt", someone))).toMatch(/Não compra, não vende, não transfere nem levanta/);
  });

  it("do not say only you can see your records: whoever runs the database can", () => {
    expect(all(legalDocument("privacy", "en", someone))).toMatch(/has technical access/);
    expect(all(legalDocument("privacy", "pt", someone))).toMatch(/tem, por isso, acesso técnico/);
  });

  it("name the buttons as the app names them, so the steps can be followed", () => {
    for (const { code } of LANGUAGES) {
      const m = messagesFor(code);
      const deletion = all(legalDocument("deletion", code, someone));
      expect(deletion).toContain(m.nav.settings);
      expect(deletion).toContain(m.settings.accountTitle);
      expect(deletion).toContain(m.account.deleteStart);
      expect(deletion).toContain(m.auth.forgot);
      expect(all(legalDocument("privacy", code, someone))).toContain(m.labels["Your data"] ?? "Your data");
    }
  });

  it("say who reads a bank, for whom, and that the password never comes here", () => {
    for (const edition of ["money", "full"] as const) {
      expect(all(legalDocument("privacy", "en", someone, edition))).toMatch(/Only the account of the person who runs the site can connect a bank[^]*Enable Banking Oy[^]*never receives the bank password/);
      expect(all(legalDocument("privacy", "pt", someone, edition))).toMatch(/Só a conta da pessoa que gere o site pode ligar um banco[^]*Enable Banking Oy[^]*nunca recebe a palavra-passe/);
    }
  });

  it("describe the app lock as Android's own check, kept on the phone", () => {
    expect(all(legalDocument("privacy", "en", someone))).toMatch(/Money OS never receives your fingerprint, face or PIN/);
    expect(all(legalDocument("privacy", "pt", someone))).toMatch(/a Money OS nunca recebe a tua impressão digital, rosto ou PIN/);
    const where = (code: "en" | "pt", word: string) =>
      legalDocument("privacy", code, someone).sections.flatMap((s) => s.paragraphs).findIndex((p) => p.includes(word));
    expect(where("pt", "Bloqueio da app")).toBe(where("en", "App lock on Android"));
  });

  it("in the money edition, describe no investments, wallets, brokers or Library", () => {
    for (const code of ["en", "pt"] as const) {
      for (const kind of LEGAL_KINDS) {
        const money = legalDocument(kind, code, someone, "money");
        expect(all(money)).not.toMatch(/investments|investimentos|Hyperliquid|blockchain|YouTube|Yahoo|Stooq|Parqet|Broker API|chaves de API|posições|holdings/i);
        expect(money.sections.map((s) => s.paragraphs.length)).toEqual(legalDocument(kind, "en", someone, "money").sections.map((s) => s.paragraphs.length));
      }
      expect(all(legalDocument("privacy", code, someone, "money"))).toContain("Frankfurter");
      expect(all(legalDocument("terms", code, someone, "money"))).toMatch(/cannot buy, sell, transfer or withdraw|Não compra, não vende, não transfere nem levanta/);
    }
    // The full edition keeps every disclosure.
    expect(all(legalDocument("privacy", "en", someone, "full"))).toContain("Hyperliquid");
  });

  it("tell someone uninstalling the app that it does not delete the account", () => {
    expect(all(legalDocument("deletion", "en", someone))).toMatch(/Uninstalling the app does \*\*not\*\* delete the account/);
    expect(all(legalDocument("deletion", "pt", someone))).toMatch(/Desinstalar a app \*\*não\*\* apaga a conta/);
  });
});
