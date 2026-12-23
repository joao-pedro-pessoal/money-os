import { textForRequest } from "@/actions/pageLanguage";
import { demoState } from "@/actions/demoState";
import OwnAccountButton from "@/components/OwnAccountButton";
import PhoneIcon from "@/components/PhoneIcon";

/** What Settings and the rest of an account's own pages say to someone looking at the examples (proxy.ts). */
export default async function NeedsAccountPage() {
  const [uiText, demo] = await Promise.all([textForRequest(), demoState()]);
  return (
    <section className="ph-card ph-start max-w-md">
      <span className="ph-icon-box" aria-hidden="true"><PhoneIcon name="shield" /></span>
      <h1 className="ph-start-title">{uiText("This page is about your own account")}</h1>
      <p className="ph-sub">{uiText("The examples have no account behind them.")}</p>
      <div className="ph-start-actions">
        <OwnAccountButton signedIn={demo?.signedIn ?? true} />
      </div>
    </section>
  );
}
