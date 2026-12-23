"use client";

import Link from "next/link";
import PhoneIcon from "./PhoneIcon";
import { useMonthSeen } from "./monthSeen";
import { useText } from "./useText";

/** On Home in the first days of a month, until the last one has been looked at. */
export default function MonthCloseReminder({ userId, month, name }: { userId: string; month: string; name: string }) {
  const uiText = useText();
  if (useMonthSeen(userId, month)) return null;
  return (
    <Link href="/analytics/month" className="ph-card ph-row">
      <span className="ph-icon-box"><PhoneIcon name="report" size={18} /></span>
      <span className="ph-row-text">
        <span className="ph-row-title first-letter:uppercase">{uiText("{0}, closed", { "0": name })}</span>
        <span className="ph-row-sub">{uiText("See what stayed and what changed")}</span>
      </span>
      <PhoneIcon name="chevron" size={18} strokeWidth={2} />
    </Link>
  );
}
