"use client";

import { useRouter } from "next/navigation";
import { markMonthSeen } from "./monthSeen";
import { useText } from "./useText";

export default function MonthSeenButton({ userId, month }: { userId: string; month: string }) {
  const uiText = useText();
  const router = useRouter();
  return <button type="button" className="btn min-h-11" onClick={() => { markMonthSeen(userId, month); router.push("/"); }}>{uiText("Seen")}</button>;
}
