import Link from "next/link";
import LanguagePicker from "./LanguagePicker";
import { currentLanguage } from "@/actions/language";
import { textForRequest } from "@/actions/pageLanguage";
import { messagesFor } from "@/lib/i18n/messages";
import { LEGAL_PATHS } from "@/lib/legal/paths";
import { operatorFrom } from "@/lib/legal/documents";

/** Around the pages anyone can read before having an account: the name, the way in, and who answers for the site. */
export default async function PublicFrame({ children }: { children: React.ReactNode }) {
  const [uiText, language] = await Promise.all([textForRequest(), currentLanguage()]);
  const legal = messagesFor(language).legal;
  const operator = operatorFrom(process.env);
  return (
    <div className="app-frame public-frame">
      <header>
        <Link href="/" className="public-brand">Money OS</Link>
        <Link href="/login" className="public-enter">{messagesFor(language).auth.signIn}</Link>
      </header>
      <main>{children}</main>
      <footer>
        {operator.name && <p>{uiText("Made by {0}.", { "0": operator.name })}{operator.email && <> <a href={`mailto:${operator.email}`}>{operator.email}</a></>}</p>}
        <nav aria-label={legal.pages}>
          <Link href={LEGAL_PATHS.privacy}>{legal.privacy}</Link>
          <Link href={LEGAL_PATHS.terms}>{legal.terms}</Link>
          <Link href={LEGAL_PATHS.deletion}>{legal.deletion}</Link>
        </nav>
        <LanguagePicker className="input w-auto py-1 text-sm" />
      </footer>
    </div>
  );
}
