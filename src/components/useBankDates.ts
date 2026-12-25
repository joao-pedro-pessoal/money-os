"use client";

import { bankDates } from "@/lib/banking/words";
import { formatFor } from "@/lib/format";
import { useLanguage } from "./LanguageContext";

export function useBankDates() {
  const { text, language } = useLanguage();
  return bankDates(text, formatFor(language).locale);
}
