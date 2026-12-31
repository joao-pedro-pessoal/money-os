import Link from "next/link";
import { getTidySummary } from "@/actions/tidy";
import { textForRequest } from "@/actions/pageLanguage";

/** Says that bank movements wait for an answer. Nothing when none do. */
export default async function TidyNotice() {
  const [uiText, { movements, names, total }] = await Promise.all([textForRequest(), getTidySummary()]);
  if (movements === 0) return null;
  return (
    <div className="card p-4 flex items-center justify-between gap-3 flex-wrap">
      <p className="text-sm min-w-0"><strong>{uiText(movements === 1 ? "{0} movement to sort" : "{0} movements to sort", { 0: movements })}</strong>
        <span className="block text-xs text-[var(--muted)] mt-1 break-words"><span translate="no">{names.join(", ")}</span>
          {total > names.length && names.length > 0 && uiText(" and {0} more", { 0: total - names.length })}</span>
      </p>
      <Link href="/transactions/tidy" className="btn inline-flex items-center min-h-11">{uiText("Sort them")}</Link>
    </div>
  );
}
