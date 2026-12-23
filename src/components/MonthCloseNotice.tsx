import { getMonthlySpending } from "@/actions/dashboard";
import { currentLanguage } from "@/actions/language";
import { currentUserId } from "@/actions/session";
import { localMonth } from "@/lib/calendar/localDay";
import { shiftMonth } from "@/lib/calendar/monthGrid";
import { localeOf } from "@/lib/i18n/languages";
import { REMIND_UNTIL_DAY } from "@/lib/reports/monthClose";
import MonthCloseReminder from "./MonthCloseReminder";

/** Whether there is a finished month worth pointing at today; the reminder itself knows if it was seen. */
export default async function MonthCloseNotice() {
  const today = new Date();
  if (today.getDate() > REMIND_UNTIL_DAY) return null;
  const [userId, language, spending] = await Promise.all([currentUserId(), currentLanguage(), getMonthlySpending(2)]);
  if (!userId || spending.months[0].total === 0) return null;
  const month = shiftMonth(localMonth(today), -1);
  const name = new Date(`${month}-15T12:00:00Z`).toLocaleDateString(localeOf(language), { month: "long", timeZone: "UTC" });
  return <MonthCloseReminder userId={userId} month={month} name={name} />;
}
