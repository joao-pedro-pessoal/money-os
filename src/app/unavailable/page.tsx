import { textForRequest } from "@/actions/pageLanguage";
import FullPageNotice from "@/components/FullPageNotice";
import ReloadButton from "@/components/ReloadButton";

/**
 * What `proxy.ts` answers with when the database cannot be reached.
 *
 * The session is checked before any page is drawn, so `(app)/error.tsx` never
 * gets the chance: the browser showed a bare "Internal Server Error". Nothing
 * here may read the database.
 */
export default async function UnavailablePage() {
  const uiText = await textForRequest();
  return (
    <FullPageNotice
      title={uiText("Can't reach your data right now")}
      text={uiText("The app is fine and nothing has been lost: the database didn't answer. Try again in a minute.")}
      action={<ReloadButton label={uiText("Try again")} />}
    />
  );
}
