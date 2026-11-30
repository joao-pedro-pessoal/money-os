import PhoneIcon from "./PhoneIcon";
import type { PhoneIconName } from "@/lib/ui/phoneIcons";

/**
 * What a phone page shows while it has nothing to list yet (F30): what goes
 * here, in one sentence, and the button that adds the first one. A list that is
 * empty because of a filter says so in its own words instead.
 */
export default function PhoneStart({ id, icon, title, text, children }: {
  id: string;
  icon: PhoneIconName;
  title: string;
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <section className="ph-card ph-start" aria-labelledby={id}>
      <span className="ph-icon-box" aria-hidden="true"><PhoneIcon name={icon} size={20} /></span>
      <h2 id={id} className="ph-start-title">{title}</h2>
      <p className="ph-sub">{text}</p>
      {children && <div className="ph-start-actions">{children}</div>}
    </section>
  );
}
