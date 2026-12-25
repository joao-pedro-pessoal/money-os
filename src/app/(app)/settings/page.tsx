import { currentInvestments } from "@/actions/releaseEdition";
import { textForRequest } from "@/actions/pageLanguage";
import { directionOf } from "@/lib/i18n/languages";
import { getHomeCardFigures,
  getBaseCurrency,
  setBaseCurrency,
  getFavouriteCurrencies,
  setFavouriteCurrencies,
  getDashboardCurrency,
  setDashboardCurrency,
  getDefaultAccountId,
  setDefaultAccountId,
  getDashboardWindowPreferences,
} from "@/actions/settings";
import { listAccountsWithState } from "@/actions/accounts";
import { SUPPORTED_CURRENCIES } from "@/lib/fx";
import ThemePicker from "@/components/ThemePicker";
import MobileModeSwitch from "@/components/MobileMode";
import SaveButton from "@/components/SaveButton";
import SettingRow from "@/components/SettingRow";
import HomeCardSettings from "@/components/HomeCardSettings";
import Link from "next/link";
import DashboardWindowSettings from "@/components/DashboardWindowSettings";
import LanguagePicker from "@/components/LanguagePicker";
import InstallApp from "@/components/InstallApp";
import PhoneQuickEntrySettings from "@/components/PhoneQuickEntrySettings";
import PhoneWidgetSettings from "@/components/PhoneWidgetSettings";
import PhoneAlertSettings from "@/components/PhoneAlertSettings";
import PhoneAppLockSettings from "@/components/PhoneAppLockSettings";
import { currentUserId, logOutOtherDevices } from "@/actions/session";
import { sessionsNotBefore } from "@/actions/sessionRevocation";
import { accountEmail } from "@/actions/auth";
import AccountSettings from "@/components/AccountSettings";
import { googleAccountState } from "@/actions/googleFlow";
import { OWNER_USER_ID } from "@/db/schema";
import { currentLanguage } from "@/actions/language";
import { localeOf } from "@/lib/i18n/languages";
import { messagesFor } from "@/lib/i18n/messages";
import { LEGAL_PATHS } from "@/lib/legal/paths";

export default async function SettingsGeneralPage() {
  const investmentsEnabled = await currentInvestments();
  const uiText = await textForRequest();
  const baseCurrency = await getBaseCurrency();
  const favourites = await getFavouriteCurrencies();
  const dashboardCurrency = await getDashboardCurrency();
  const [defaultAccountId, activeAccounts] = await Promise.all([
    getDefaultAccountId(),
    listAccountsWithState(),
  ]);
  const { preferences: dashboardWindows } = await getDashboardWindowPreferences();
  const homeCard = await getHomeCardFigures();
  const userId = await currentUserId();
  const sessionsEndedAt = userId ? await sessionsNotBefore(userId) : null;
  const email = await accountEmail();
  const google = await googleAccountState();
  const language = await currentLanguage();
  const w = messagesFor(language).settings;
  const legal = messagesFor(language).legal;

  return (
    <div translate="no" lang={language} dir={directionOf(language)} className="space-y-6">
      <div className="card">
        <SettingRow
          title={w.appTitle}
          description={w.appText}
        >
          <div className="space-y-2">
            <InstallApp />
            <Link href="/settings/phone" className="text-xs text-[var(--accent-text)]">
              {w.phoneLink}
            </Link>
          </div>
        </SettingRow>
        <SettingRow
          title={w.languageTitle}
          description={w.languageText}
        >
          <LanguagePicker />
        </SettingRow>
      </div>
      <div className="card">
        <SettingRow
          title={w.baseTitle}
          description={w.baseText}
        >
          <form action={setBaseCurrency} className="flex gap-2">
            <select aria-label={w.baseTitle} name="baseCurrency" className="input" defaultValue={baseCurrency}>
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {uiText(c.label ?? "")}
                </option>
              ))}
            </select>
            <SaveButton>{w.save}</SaveButton>
          </form>
        </SettingRow>

        {/* A short list you pick, not every currency with a rate: a dropdown
            of 170 entries is a worse answer to "show me this in dollars" than
            two buttons on the dashboard. */}
        <SettingRow
          title={w.favouritesTitle}
          description={w.favouritesText}
          stacked
        >
          <form action={setFavouriteCurrencies} className="space-y-3">
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {SUPPORTED_CURRENCIES.map((c) => {
                const isBase = c.code === baseCurrency;
                return (
                  <label key={c.code} className="flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      name="favouriteCurrencies"
                      value={c.code}
                      defaultChecked={favourites.includes(c.code)}
                      // The base is always available and can't be removed —
                      // it's the one denomination everything falls back to.
                      disabled={isBase}
                    />
                    <span className={isBase ? "text-[var(--muted)]" : undefined}>
                      {c.code}
                      {isBase && w.baseMark}
                    </span>
                  </label>
                );
              })}
            </div>
            <SaveButton>{w.saveFavourites}</SaveButton>
          </form>
        </SettingRow>

        {investmentsEnabled && (<SettingRow
          title={w.dashboardCurrencyTitle}
          description={w.dashboardCurrencyText}
        >
          <form action={setDashboardCurrency} className="flex gap-2">
            <select
              aria-label={w.dashboardCurrencyTitle}
              name="dashboardCurrency"
              className="input"
              defaultValue={dashboardCurrency ?? ""}
            >
              <option value="">{w.sameAsBase(baseCurrency)}</option>
              {favourites
                .filter((c) => c !== baseCurrency)
                .map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
            </select>
            <SaveButton>{w.save}</SaveButton>
          </form>
        </SettingRow>)}

        <SettingRow
          title={w.defaultAccountTitle}
          description={w.defaultAccountText}
        >
          <form action={setDefaultAccountId} className="flex gap-2">
            <select
              aria-label={w.defaultAccountTitle}
              name="defaultAccountId"
              className="input"
              defaultValue={defaultAccountId ?? ""}
            >
              <option value="">{w.noDefault}</option>
              {activeAccounts.map((a) => (
                <option translate="no" key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <SaveButton>{w.save}</SaveButton>
          </form>
        </SettingRow>

        <SettingRow title={uiText("First card on Home")} description={uiText("Choose up to three figures to show under the total.")} stacked>
          <HomeCardSettings chosen={homeCard} />
        </SettingRow>

        <SettingRow title={w.appearanceTitle} description={w.appearanceText} stacked>
          <ThemePicker />
        </SettingRow>

        {/* Phone only: the choice used to sit above every page, which cost a phone screen a fifth of its height. */}
        <div className="mobile-mode-setting">
          <SettingRow title={uiText("Mobile display mode")} description={uiText("Simple shows only the essentials of each page; Complex shows every option.")} stacked>
            <MobileModeSwitch />
          </SettingRow>
        </div>

        {investmentsEnabled && (<SettingRow
          title={w.windowsTitle}
          description={w.windowsText}
          stacked
        >
          <DashboardWindowSettings preferences={dashboardWindows} />
        </SettingRow>)}
      </div>

      {/* Only inside the Android app; renders nothing in a browser. */}
      <PhoneQuickEntrySettings />
      <PhoneAlertSettings />
      <PhoneWidgetSettings />
      <PhoneAppLockSettings />

      <div className="card">
        <SettingRow
          title={w.accountTitle}
          description={w.accountText}
        >
          <AccountSettings email={email} canDelete={userId !== null && userId !== OWNER_USER_ID} google={google} />
        </SettingRow>
        <SettingRow
          title={w.devicesTitle}
          description={
            <>
              {w.devicesText}
              {sessionsEndedAt &&
                w.lastDone(sessionsEndedAt.toLocaleString(localeOf(language), { dateStyle: "medium", timeStyle: "short" }))}
            </>
          }
        >
          <form action={logOutOtherDevices}>
            <button type="submit" className="btn-secondary md:whitespace-nowrap">
              {w.logOutOthers}
            </button>
          </form>
        </SettingRow>
        <SettingRow title={uiText("Help and feedback")} description={uiText("Problems, ideas, questions")}>
          <div className="flex flex-col gap-1 text-sm">
            <Link href="/feedback" className="text-[var(--accent-text)]">{uiText("Write a message")}</Link>
            <Link href="/share" className="text-[var(--accent-text)]">{uiText("Share Money OS")}</Link>
            {userId === OWNER_USER_ID && <Link href="/service" className="text-[var(--accent-text)]">{uiText("Money OS status")}</Link>}
          </div>
        </SettingRow>
        <SettingRow title={legal.settingsTitle} description={legal.settingsText}>
          <div className="flex flex-col gap-1 text-sm">
            <Link href={LEGAL_PATHS.privacy} className="text-[var(--accent-text)]">
              {legal.privacyNotice}
            </Link>
            <Link href={LEGAL_PATHS.terms} className="text-[var(--accent-text)]">
              {legal.termsOfUse}
            </Link>
            <Link href={LEGAL_PATHS.deletion} className="text-[var(--accent-text)]">
              {legal.deletion}
            </Link>
          </div>
        </SettingRow>
      </div>

      {/* This was buried three cards down inside Settings, which is why it was
          impossible to find. It gets its own page and its own nav entry now. */}
      <Link href="/import" className="card p-4 block hover:opacity-90 transition-opacity">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium">{w.importTitle}</div>
            <p className="text-xs text-[var(--muted)] mt-1 max-w-xl">{w.importText}</p>
          </div>
          <span className="text-[var(--accent-text)] text-sm whitespace-nowrap">{w.open}</span>
        </div>
      </Link>
    </div>
  );
}
