/** How a bank, its days and its times are written on screen. Pure. */
import type { TextTranslator } from "@/lib/i18n/text";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Banks whose name has every word typed, in any order and with or without accents. */
export function findBanks<T extends { name: string }>(banks: T[], typed: string): T[] {
  const words = plain(typed).split(/\s+/).filter(Boolean);
  return banks.filter(bank => words.every(word => plain(bank.name).includes(word)));
}

/** Two letters in place of a logo: nobody's trademark, and nothing fetched. */
export function bankInitials(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "").slice(0, 2)).toUpperCase();
}

/** "Mock ASPSP •••• 0154" */
export const bankAccountName = (name: string, ending: string) => (ending ? `${name} ••••\u00a0${ending}` : name);

export function bankDates(uiText: TextTranslator, locale: string, now = new Date()) {
  const written = (date: Date, year: number, timeZone?: string) =>
    date.toLocaleDateString(locale, { day: "numeric", month: "long", ...(year === now.getFullYear() ? {} : { year: "numeric" }), timeZone });
  return {
    /** A calendar day, the same wherever it is read. */
    day: (value: string) => { const date = new Date(`${value.slice(0, 10)}T00:00:00Z`); return written(date, date.getUTCFullYear(), "UTC"); },
    /** When something happened, on this computer's clock. */
    moment: (value: string) => {
      const at = new Date(value), time = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
      return at.toDateString() === now.toDateString() ? uiText("today at {time}", { time }) : `${written(at, at.getFullYear())}, ${time}`;
    },
  };
}
