import Link from "next/link";
import { getTidy } from "@/actions/tidy";
import { textForRequest } from "@/actions/pageLanguage";
import TidyMovements from "@/components/TidyMovements";

/** Bank movements with no answer yet, one question for each name. */
export default async function TidyPage() {
  const [uiText, tidy] = await Promise.all([textForRequest(), getTidy()]);
  const movements = tidy.groups.reduce((n, g) => n + g.entries.length, 0);
  return (
    <div className="space-y-4 max-w-[820px]">
      <div>
        <Link href="/transactions" className="text-xs text-[var(--accent-text)] inline-flex items-center min-h-11">{uiText("← Cash Flow")}</Link>
        <h1 className="text-lg font-semibold ph-route-title">{uiText("Sort movements")}</h1>
        {movements > 0 && <p className="text-sm text-[var(--muted)] mt-1">
          {uiText("Names: {0}. Movements: {1}.", { 0: tidy.groups.length, 1: movements })} {uiText("Answer once for each name and the next ones like it are sorted for you.")}
        </p>}
      </div>
      <TidyMovements {...tidy} />
    </div>
  );
}
