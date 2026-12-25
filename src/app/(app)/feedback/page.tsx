import PhoneIcon from "@/components/PhoneIcon";
import RetryableForm from "@/components/RetryableForm";
import { submitFeedback } from "@/actions/feedback";
import { textForRequest } from "@/actions/pageLanguage";
import { FEEDBACK_MAX, FEEDBACK_TOPICS } from "@/lib/operations/feedback";

/** One short form to tell whoever runs the site what is wrong, missing or unclear. */
export default async function FeedbackPage() {
  const uiText = await textForRequest();
  return (
    <div className="space-y-4 max-w-xl ph-route">
      <h1 className="text-lg font-semibold ph-route-title"><span className="phone-only ph-icon-box"><PhoneIcon name="help" /></span>{uiText("Help and feedback")}</h1>
      <div className="card p-4">
        <RetryableForm action={submitFeedback} savedMessage="Sent. Thank you." fieldsClassName="space-y-4">
          <fieldset>
            <legend className="text-sm font-medium mb-3">{uiText("What is it about?")}</legend>
            <div className="flex flex-wrap gap-2">
              {FEEDBACK_TOPICS.map((topic, i) => (
                <label key={topic.value} className="choice-chip">
                  <input type="radio" name="topic" value={topic.value} defaultChecked={i === 0} required />
                  {uiText(topic.label)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm">{uiText("Tell us, in your own words")}
            <textarea name="message" className="input mt-1" rows={5} maxLength={FEEDBACK_MAX} required />
          </label>
          <label className="flex items-start gap-3 text-sm">
            <input type="checkbox" name="device" defaultChecked className="mt-1" />
            <span>{uiText("Include the app version and the phone model")}<span className="block text-xs text-[var(--muted)] mt-0.5">{uiText("Balances and movements are never included")}</span></span>
          </label>
          <button type="submit" className="btn w-full">{uiText("Send")}</button>
        </RetryableForm>
      </div>
      <p className="text-xs text-[var(--muted)]">{uiText("We reply to your account's email.")}</p>
    </div>
  );
}
