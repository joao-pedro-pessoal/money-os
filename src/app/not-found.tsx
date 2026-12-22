import Link from "next/link";
import { textForRequest } from "@/actions/pageLanguage";
import FullPageNotice from "@/components/FullPageNotice";

/** An address with nothing behind it: in the app's own look and language, with a way back. */
export default async function NotFound() {
  const uiText = await textForRequest();
  return (
    <FullPageNotice
      title={uiText("This page doesn't exist")}
      text={uiText("The address may have changed or been mistyped. Your data is as you left it.")}
      action={<Link href="/" className="btn inline-block">{uiText("Back to the dashboard")}</Link>}
    />
  );
}
