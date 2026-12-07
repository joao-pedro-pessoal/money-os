/**
 * The figures under the total on Home's first card. The person picks which;
 * the card has room for three side by side on a phone, so three at most, kept
 * in this order whatever order they were ticked in.
 */
export const HOME_CARD_FIGURES = ["accounts", "available", "reserved", "coming", "owed"] as const;
export type HomeCardFigure = (typeof HOME_CARD_FIGURES)[number];

export const HOME_CARD_DEFAULT: HomeCardFigure[] = ["accounts", "available", "owed"];
export const HOME_CARD_MAX = 3;

/** The label each figure has elsewhere in the app, so it reads the same here. */
export const HOME_CARD_LABELS: Record<HomeCardFigure, string> = {
  accounts: "In accounts",
  available: "Available",
  reserved: "Reserved",
  coming: "Coming in",
  owed: "What you owe",
};

/** Known figures only, each once, in the card's order, at most three. */
export function normalizeHomeCard(chosen: readonly unknown[]): HomeCardFigure[] {
  return HOME_CARD_FIGURES.filter((figure) => chosen.includes(figure)).slice(0, HOME_CARD_MAX);
}

/**
 * What was saved, or the default when nothing was. A saved empty list is a
 * choice (the total alone) and is kept; anything unreadable is the default.
 */
export function parseHomeCard(saved: string | null | undefined): HomeCardFigure[] {
  if (saved === null || saved === undefined || saved === "") return HOME_CARD_DEFAULT;
  try {
    const value = JSON.parse(saved);
    return Array.isArray(value) ? normalizeHomeCard(value) : HOME_CARD_DEFAULT;
  } catch {
    return HOME_CARD_DEFAULT;
  }
}
