import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { currentLanguage } from "@/actions/language";
import { textForRequest } from "@/actions/pageLanguage";
import { siteAddress } from "@/actions/siteAddress";
import DemoButton from "@/components/DemoButton";
import PhoneIcon from "@/components/PhoneIcon";
import PublicFrame from "@/components/PublicFrame";
import SiteQr from "@/components/SiteQr";
import { demoLanguage } from "@/lib/demo/identity";
import type { PhoneIconName } from "@/lib/ui/phoneIcons";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [uiText, address] = await Promise.all([textForRequest(), siteAddress()]);
  return { title: `Money OS: ${uiText("know how much you can still spend")}`, alternates: { canonical: `${address}/` } };
}

/** The app's page in the store, once there is one. Until then the way in is an account on the site. */
function storeAddress(): string | null {
  const address = process.env.PLAY_STORE_URL?.trim();
  return address?.startsWith("https://play.google.com/") ? address : null;
}

/**
 * What the site's address shows to someone with no account here (proxy.ts).
 * Every sentence is something the app does today; the picture is the app itself
 * over the examples.
 */
export default async function WelcomePage() {
  const [uiText, language, address] = await Promise.all([textForRequest(), currentLanguage(), siteAddress()]);
  const store = storeAddress();
  const points: { icon: PhoneIconName; title: string; text: string }[] = [
    { icon: "pie", title: uiText("See where it goes"), text: uiText("Every expense in its category.") },
    { icon: "target", title: uiText("Save for what you want"), text: uiText("Goals that show what is missing.") },
    { icon: "shield", title: uiText("Yours alone"), text: uiText("Delete everything whenever you want.") },
  ];
  const questions = [
    { q: uiText("Do I have to connect my bank?"), a: uiText("No. You write down what you spend, or import the file your bank gives you.") },
    { q: uiText("Can I take my data with me?"), a: uiText("Yes. You can download all of it, and delete your account, in Settings.") },
    { q: uiText("Does it work on a computer?"), a: uiText("Yes. The same account opens on a phone and on a computer.") },
  ];
  return (
    <PublicFrame>
      <div className="welcome-top">
        <div className="welcome-words">
          {/* The stars mark the words in gold, wherever a language puts them. */}
          <h1>{uiText("Know how much you can *still spend*").split("*").map((part, i) => i % 2 === 1 ? <span key={i}>{part}</span> : part)}</h1>
          <p>{uiText("Accounts, expenses, budgets and goals in one place. No ads.")}</p>
          <div className="welcome-actions">
            {store
              ? <a className="btn" href={store}>{uiText("Install from Google Play")}</a>
              : <Link className="btn" href="/login?start=account">{uiText("Create an account")}</Link>}
            <DemoButton className="btn-secondary">{uiText("See it with examples")}</DemoButton>
          </div>
          <div className="welcome-qr">
            <SiteQr address={address} label={uiText("QR code with this site's address")} />
            <p><strong>{uiText("On a computer?")}</strong><br />{uiText("Point your phone's camera here.")}</p>
          </div>
        </div>
        <div className="welcome-phone">
          <Image src={`/welcome/home-${demoLanguage(language)}.png`} width={780} height={1240} priority unoptimized alt={uiText("Money OS on a phone, with sample data: net worth, this month and the latest entries.")} />
        </div>
      </div>
      <ul className="welcome-points">
        {points.map(point => <li key={point.icon}><span className="ph-icon-box"><PhoneIcon name={point.icon} /></span><h2>{point.title}</h2><p>{point.text}</p></li>)}
      </ul>
      <section aria-labelledby="questions" className="welcome-questions">
        <h2 id="questions">{uiText("Questions")}</h2>
        {questions.map(({ q, a }) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </section>
    </PublicFrame>
  );
}
