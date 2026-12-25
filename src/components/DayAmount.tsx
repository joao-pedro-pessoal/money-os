"use client";

import { usePrivacy } from "./PrivacyContext";
import { useLanguage } from "./LanguageContext";
import { localeOf } from "@/lib/i18n/languages";

/** A day's spending in the width of a calendar square: whole units, hidden with every other amount. */
export default function DayAmount({ value }: { value: number }) {
  const { hidden } = usePrivacy();
  const { language } = useLanguage();
  if (hidden) return <>••</>;
  return <>{value < 1 ? "<1" : Math.round(value).toLocaleString(localeOf(language), { useGrouping: false })}</>;
}
