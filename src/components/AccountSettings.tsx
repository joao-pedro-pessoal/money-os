"use client";

import { useText } from "@/components/useText";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteAccount, replaceRecoveryCode } from "@/actions/auth";
import { signInKeyFor } from "@/lib/accounts/credentials";
import { serverMessageIn } from "@/lib/i18n/messages";
import { useLanguage } from "./LanguageContext";
import GoogleMethods from "./GoogleMethods";
import GoogleButton from "./GoogleButton";
import type { GoogleAccountState } from "@/lib/accounts/google";
import { googleText } from "@/lib/accounts/googleText";

/**
 * The account itself in Settings: whose it is, and a new recovery code.
 *
 * A new code asks for the password first. A session alone — a phone left
 * unlocked, a cookie seen — must not be enough to take the way back in, and
 * the old code stops working the moment the new one exists.
 */
export default function AccountSettings({ email, canDelete, google = { enabled: false, hasPassword: true, linked: false, email: null, confirmation: null } }: { email: string | null; canDelete: boolean; google?: GoogleAccountState }) {
  const uiText = useText();
  const router = useRouter();
  const { m, language } = useLanguage();
  const googleSays = googleText(language);
  const w = m.account;
  const [asking, setAsking] = useState(!google.hasPassword && google.confirmation === "recovery-code");
  const [deleting, setDeleting] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteProblem, setDeleteProblem] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  const make = async () => {
    if (busy || !email) return;
    if (google.hasPassword && !password) return setProblem(w.writePassword);
    setBusy(true);
    setProblem(null);
    try {
      const outcome = await replaceRecoveryCode(google.hasPassword ? { signInKey: await signInKeyFor(email, password) } : {});
      if (outcome.kind === "ok") {
        setCode(outcome.recoveryCode);
        setAsking(false);
        setPassword("");
      } else if (outcome.kind === "wrong") {
        setProblem(w.notThisPassword);
      } else if (outcome.kind === "locked") {
        setProblem(w.tooMany);
      } else {
        setProblem(googleSays(serverMessageIn(m, outcome.reason)));
      }
    } catch {
      setProblem(w.unreachable);
    }
    setBusy(false);
  };

  const remove = async () => {
    if (busy || !email) return;
    if (google.hasPassword && !deletePassword) return setDeleteProblem(w.writePassword);
    setBusy(true);
    setDeleteProblem(null);
    try {
      const outcome = await deleteAccount({
        ...(google.hasPassword ? { signInKey: await signInKeyFor(email, deletePassword) } : {}),
        confirmEmail,
      });
      if (outcome.kind === "deleted") {
        router.replace("/login");
        return;
      }
      setDeleteProblem(
        outcome.kind === "wrong"
          ? w.notThisPasswordNothingDeleted
          : outcome.kind === "locked"
            ? w.tooMany
            : googleSays(serverMessageIn(m, outcome.reason))
      );
    } catch {
      setDeleteProblem(w.unreachableNothingDeleted);
    }
    setBusy(false);
  };

  return (
    <div className="space-y-3">
      <div className="text-sm">
        {w.signedInAs} <span className="font-medium">{email ?? "—"}</span>
      </div>
      <GoogleMethods email={email} state={google} />

      {code && (
        <div className="rounded-lg border p-3 space-y-1" style={{ borderColor: "var(--amber)" }}>
          <div className="text-sm font-medium">{w.newCodeTitle}</div>
          <p className="font-mono text-base tracking-wider break-all select-all">{code}</p>
          <p className="text-xs text-[var(--muted)]">{w.newCodeNote}</p>
        </div>
      )}

      {!google.hasPassword && !asking ? <GoogleButton intent="confirm" purpose="recovery-code" /> : asking ? (
        <form
          method="post"
          action="/settings"
          className="flex flex-wrap gap-2 items-end"
          onSubmit={(event) => {
            event.preventDefault();
            void make();
          }}
        >
          {google.hasPassword && <label className="text-xs">
            {w.yourPassword}
            <input
              className="input mt-1"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>}
          <button type="submit" className="btn" disabled={busy}>
            {busy ? w.checking : w.makeCode}
          </button>
          <button type="button" className="btn-quiet w-auto!" onClick={() => setAsking(false)}>
            {w.cancel}
          </button>
        </form>
      ) : (
        <button type="button" className="btn-secondary" disabled={!email} onClick={() => setAsking(true)}>
          {w.newCode}
        </button>
      )}

      {problem && (
        <p role="alert" className="text-xs text-[var(--red)]">
          {uiText(problem ?? "")}
        </p>
      )}

      {canDelete && (
        <div className="pt-3 mt-3 border-t border-[var(--border)] space-y-2">
          {deleting ? (
            <form
              method="post"
              action="/settings"
              className="space-y-2"
              onSubmit={(event) => {
                event.preventDefault();
                void remove();
              }}
            >
              <p className="text-xs text-[var(--red)]">
                {w.deleteWarning}
              </p>
              <div className="flex flex-wrap gap-2 items-end">
                <label className="text-xs">
                  {w.typeEmail}
                  <input
                    className="input mt-1"
                    type="email"
                    autoComplete="off"
                    value={confirmEmail}
                    onChange={(e) => setConfirmEmail(e.target.value)}
                  />
                </label>
                {google.hasPassword && <label className="text-xs">
                  {w.yourPassword}
                  <input
                    className="input mt-1"
                    type="password"
                    autoComplete="current-password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                  />
                </label>}
              </div>
              <div className="flex flex-wrap gap-2">
                {!google.hasPassword && google.confirmation !== "delete" ? <GoogleButton intent="confirm" purpose="delete" /> :
                <button
                  type="submit"
                  className="btn"
                  style={{ background: "var(--red)", color: "var(--background)" }}
                  disabled={busy || confirmEmail.trim().toLowerCase() !== (email ?? "").toLowerCase()}
                >
                  {busy ? w.deleting : w.deleteMine}
                </button>}
                <button type="button" className="btn-quiet w-auto!" onClick={() => setDeleting(false)}>
                  {w.cancel}
                </button>
              </div>
              {deleteProblem && (
                <p role="alert" className="text-xs text-[var(--red)]">
                  {deleteProblem}
                </p>
              )}
            </form>
          ) : (
            <button
              type="button"
              className="text-xs text-[var(--red)] hover:underline"
              disabled={!email}
              onClick={() => setDeleting(true)}
            >
              {w.deleteStart}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
