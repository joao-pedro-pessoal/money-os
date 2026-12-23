"use client";

import Link from "next/link";
import MobileModeSwitch from "./MobileMode";
import PhoneIcon from "./PhoneIcon";
import { useNav } from "./NavContext";
import { useTheme } from "./ThemeContext";
import { useLanguage } from "./LanguageContext";
import { useText } from "./useText";

/**
 * The settings a phone reaches from "More" (F30): what used to crowd the top
 * of every screen — light or dark, Simple or Complex — and the full menu,
 * which stays one tap away for any page the tiles above do not name.
 */
export default function MoreSettings({ owner = false }: { owner?: boolean }) {
  const uiText = useText();
  const { t } = useLanguage();
  const { mode, toggleMode } = useTheme();
  const { setOpen } = useNav();
  return (
    <ul className="ph-list">
      <li className="ph-list-row ph-mode-row">
        <span>{uiText("Display")}</span>
        <MobileModeSwitch />
      </li>
      <li>
        <button type="button" className="ph-list-row" onClick={toggleMode}>
          <span>{mode === "light" ? t.switchDark : t.switchLight}</span>
          <PhoneIcon name={mode === "light" ? "moon" : "sun"} size={18} />
        </button>
      </li>
      <li>
        <Link href="/settings" className="ph-list-row">
          <span>{t.settings}</span>
          <span className="ph-list-hint">{uiText("Theme, language, account and backups")}<PhoneIcon name="chevron" size={16} strokeWidth={2} /></span>
        </Link>
      </li>
      <li>
        <button type="button" className="ph-list-row" onClick={() => setOpen(true)} aria-controls="app-nav">
          <span>{uiText("All pages")}</span>
          <PhoneIcon name="menu" size={18} />
        </button>
      </li>
      <li>
        <Link href="/share" className="ph-list-row">
          <span>{uiText("Share Money OS")}</span>
          <span className="ph-list-hint">{uiText("Link and QR code")}<PhoneIcon name="chevron" size={16} strokeWidth={2} /></span>
        </Link>
      </li>
      <li>
        <Link href="/feedback" className="ph-list-row">
          <span>{uiText("Help and feedback")}</span>
          <span className="ph-list-hint">{uiText("Problems, ideas, questions")}<PhoneIcon name="chevron" size={16} strokeWidth={2} /></span>
        </Link>
      </li>
      {owner && (
        <li>
          <Link href="/service" className="ph-list-row">
            <span>{uiText("Money OS status")}</span>
            <span className="ph-list-hint">{uiText("Only you see this page.")}<PhoneIcon name="chevron" size={16} strokeWidth={2} /></span>
          </Link>
        </li>
      )}
    </ul>
  );
}
