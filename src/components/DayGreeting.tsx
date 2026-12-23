"use client";

import { useSyncExternalStore } from "react";
import { localeOf } from "@/lib/i18n/languages";
import { greetingFor } from "@/lib/ui/phoneSummary";
import { useLanguage } from "./LanguageContext";
import { useText } from "./useText";

const never = () => () => {};

/** The computer's home title: a greeting and the day, read on the device so the server's clock never decides them. */
export default function DayGreeting() {
  const { language } = useLanguage();
  const uiText = useText();
  const hour = useSyncExternalStore(never, () => new Date().getHours(), () => null);
  const day = useSyncExternalStore(never, () => new Date().toLocaleDateString(localeOf(language), { weekday: "long", day: "numeric", month: "long" }), () => "");
  return <div>
    <h1 className="text-lg font-semibold">{uiText(hour === null ? "Dashboard" : greetingFor(hour))}</h1>
    <p className="page-head-sub">{day || " "}</p>
  </div>;
}
