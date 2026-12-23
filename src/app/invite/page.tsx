import type { Metadata } from "next";
import Link from "next/link";
import { textForRequest } from "@/actions/pageLanguage";
import PhoneIcon from "@/components/PhoneIcon";
import PublicFrame from "@/components/PublicFrame";
import type { PhoneIconName } from "@/lib/ui/phoneIcons";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const uiText = await textForRequest();
  // For the people who were sent it, not for a search engine.
  return { title: `${uiText("You are invited to try Money OS")} · Money OS`, robots: { index: false } };
}

/** The test's own page on Google Play, once the test is open (docs/PLAY_STORE.md). */
function testAddress(): string | null {
  const address = process.env.PLAY_TEST_URL?.trim();
  return address?.startsWith("https://play.google.com/") ? address : null;
}

/**
 * The steps for someone asked to test the app before it opens to everyone. The
 * invitation code is never here: this address may be passed on, and the code is
 * sent to each person.
 */
export default async function InvitePage() {
  const uiText = await textForRequest();
  const test = testAddress();
  const steps: { icon: PhoneIconName; title: string; text: string }[] = [
    { icon: "check", title: uiText("Join the test on Google Play"), text: test ? uiText("Open the link with your Google account") : uiText("The link reaches you by message when the test opens") },
    { icon: "import", title: uiText("Install the app"), text: uiText("From Google Play, like any other") },
    { icon: "wallet", title: uiText("Create an account and record an expense"), text: uiText("Use the invitation code you were sent. It takes a few minutes") },
  ];
  return (
    <PublicFrame>
      <div className="invite">
        <div className="ph-hero"><h1>{uiText("You are invited to try Money OS")}</h1><p>{uiText("Thank you for helping in the first 14 days.")}</p></div>
        <ol className="ph-card">
          {steps.map(step => <li key={step.title}><span className="ph-icon-box"><PhoneIcon name={step.icon} size={18} /></span><span><strong>{step.title}</strong><small>{step.text}</small></span></li>)}
        </ol>
        <section className="ph-card">
          <h2 className="ph-h2">{uiText("We ask only two things of you")}</h2>
          <p className="ph-sub">{uiText("Stay in the test for the 14 days, and use “Help and feedback” whenever something makes no sense.")}</p>
        </section>
        {test ? <a className="btn" href={test}>{uiText("Start")}</a> : <Link className="btn" href="/login?start=account">{uiText("Create an account")}</Link>}
        <p className="ph-sub">{uiText("You can leave and delete your account whenever you want.")}</p>
      </div>
    </PublicFrame>
  );
}
