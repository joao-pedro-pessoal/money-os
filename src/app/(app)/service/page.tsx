import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import PhoneIcon from "@/components/PhoneIcon";
import { currentLanguage } from "@/actions/language";
import { isOwner } from "@/actions/owner";
import { textForRequest } from "@/actions/pageLanguage";
import { getServiceStatus, setServiceNotices } from "@/actions/serviceStatus";
import { localeOf } from "@/lib/i18n/languages";
import { searchablePages, settingsTabs } from "@/lib/navigation";
import { FEEDBACK_TOPICS } from "@/lib/operations/feedback";
import type { ServiceState } from "@/lib/operations/serviceStatus";

/** Whether the site is well, who may join it and what people wrote. Only whoever runs it can open this. */
export default async function ServicePage() {
  if (!(await isOwner())) notFound();
  const [uiText, language, status] = await Promise.all([textForRequest(), currentLanguage(), getServiceStatus()]);
  const when = (date: Date) => date.toLocaleString(localeOf(language), { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Lisbon" });
  const pages = [...searchablePages(true), ...settingsTabs(true)];
  const nameOf = (area: string) => {
    const label = pages.find(page => page.href === area)?.label;
    return label ? uiText(label) : area;
  };
  const { database, backup, failures, registration, notices, messages } = status;
  const full = registration.limit !== null && registration.accounts >= registration.limit;

  return (
    <div className="space-y-4 max-w-2xl ph-route">
      <div>
        <h1 className="text-lg font-semibold ph-route-title"><span className="phone-only ph-icon-box"><PhoneIcon name="shield" /></span>{uiText("Money OS status")}</h1>
        <p className="text-xs text-[var(--muted)] mt-1">{uiText("Only you see this page.")}</p>
      </div>

      <div><ul className="ph-list">
        <Line state="ok" title={uiText("The site is working")}>{uiText("The database answered in {0} ms", { "0": status.answeredIn })}</Line>
        <Line state={database} title={uiText(database === "ok" ? "Database up to date" : database === "attention" ? "The database is missing changes" : "Database changes not confirmed")}>
          {uiText(database === "ok" ? "Every change is applied" : database === "attention" ? "Some parts of the app can fail until they are applied." : "The database did not say which changes it has.")}
        </Line>
        <Line state={backup?.state ?? "unknown"} title={uiText("Backup")}>
          {!backup ? uiText("This could not be read.") : backup.lastAt ? uiText("The last one recorded: {0}", { "0": when(backup.lastAt) }) : uiText("None recorded yet.")}
        </Line>
        {!failures ? <Line state="unknown" title={uiText("Failures in the last 24 hours")}>{uiText("This could not be read.")}</Line> : <Line state={failures.total === 0 ? "ok" : "attention"} title={failures.total === 0 ? uiText("No failures in the last 24 hours") : uiText(failures.total === 1 ? "{count} failure in the last 24 hours" : "{count} failures in the last 24 hours", { count: failures.total })}>
          {failures.areas.length === 0 ? null : failures.areas.slice(0, 5).map(f => (
            <span key={f.area} className="block break-words">{nameOf(f.area)}{f.count > 1 ? ` (${f.count})` : ""}, {when(f.lastAt)}</span>
          ))}
        </Line>}
      </ul></div>

      <section className="card p-4 space-y-3">
        <h2 className="text-sm font-semibold">{uiText("New accounts")}</h2>
        <div className="flex justify-between gap-3 text-xs text-[var(--muted)]">
          <span>{uiText(registration.mode === "invite" ? "By invitation only" : registration.mode === "open" ? "Open to everyone" : "Closed")}</span>
          <span>{registration.limit === null ? uiText("The limit cannot be read") : uiText("{0} of {1} accounts", { "0": registration.accounts, "1": registration.limit })}</span>
        </div>
        {registration.limit !== null && (
          <div className="ph-bar"><span style={{ width: `${Math.min(100, (registration.accounts / registration.limit) * 100)}%` }} /></div>
        )}
        {full && <p className="text-xs text-[var(--amber)]">{uiText("There is no room for anyone else.")}</p>}
        <p className="text-xs text-[var(--muted)]">{uiText("This is changed in the hosting service's settings, not here.")}</p>
      </section>

      <section className="card p-4">
        <h2 className="text-sm font-semibold mb-3">{uiText("Tell me when")}</h2>
        <form action={setServiceNotices} className="space-y-3">
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" name="failures" defaultChecked={notices.failures} />{uiText("A page fails")}</label>
          <label className="flex items-center gap-3 text-sm"><input type="checkbox" name="backup" defaultChecked={notices.backup} />{uiText("A backup is missed")}</label>
          <button type="submit" className="btn-secondary">{uiText("Save")}</button>
        </form>
        <p className="text-xs text-[var(--muted)] mt-3">{uiText("Notices appear in the bell and, with notifications on, on your phone. If the whole site stops, no notice can arrive.")}</p>
      </section>

      <section className="card p-4">
        <h2 className="text-sm font-semibold">{uiText("Messages received")}</h2>
        {!messages?.length ? <p className="text-xs text-[var(--muted)] mt-2">{uiText(messages ? "No messages yet." : "This could not be read.")}</p> : (
          <ul className="divide-y divide-[var(--border)]">
            {messages.map(m => (
              <li key={m.id} className="py-3 text-sm">
                <div className="text-xs text-[var(--muted)]">{uiText(FEEDBACK_TOPICS.find(t => t.value === m.topic)?.label ?? m.topic)}, {when(m.createdAt)}</div>
                <p className="mt-1 whitespace-pre-wrap break-words" translate="no">{m.message}</p>
                <div className="text-xs text-[var(--muted)] mt-1 break-words" translate="no">
                  {m.email && <a className="text-[var(--accent-text)] inline-flex items-center min-h-11 md:min-h-0" href={`mailto:${m.email}`}>{m.email}</a>}
                  {m.device && <span className="block">{m.device}</span>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Line({ state, title, children }: { state: ServiceState; title: string; children?: ReactNode }) {
  const colour = state === "ok" ? "var(--green)" : "var(--amber)";
  return (
    <li className="flex items-start gap-3 py-3">
      <span className="service-mark" style={{ color: colour }}><PhoneIcon name={state === "ok" ? "check" : state === "attention" ? "clock" : "help"} size={18} /></span>
      <div className="min-w-0">
        <div className="text-sm font-medium">{title}</div>
        {children && <div className="text-xs text-[var(--muted)] mt-0.5">{children}</div>}
      </div>
    </li>
  );
}
