import PhoneIcon from "@/components/PhoneIcon";
import { directionOf } from "@/lib/i18n/languages";
import SettingsTabs from "@/components/SettingsTabs";
import { currentLanguage, words } from "@/actions/language";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const language = await currentLanguage();
  const w = (await words()).settings;
  return (
    <div className="space-y-6 max-w-4xl ph-route">
      <h1 translate="no" lang={language} dir={directionOf(language)} className="text-lg font-semibold ph-route-title"><span className="phone-only ph-icon-box"><PhoneIcon name="sliders" /></span>{w.title}</h1>
      <SettingsTabs />
      <div className="space-y-6">{children}</div>
    </div>
  );
}
