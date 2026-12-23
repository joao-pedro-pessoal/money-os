"use client";

import { leaveDemo } from "@/actions/demo";
import { useText } from "./useText";

/** Out of the examples and into an account: the visitor's own, or a new one. */
export default function OwnAccountButton({ signedIn }: { signedIn: boolean }) {
  const uiText = useText();
  const look = "btn w-full min-h-11 inline-flex items-center justify-center";
  if (signedIn) return <form action={leaveDemo} data-demo-allowed><button type="submit" className={look}>{uiText("Go to my account")}</button></form>;
  // A full load: signing in is outside the examples, and ends them (proxy.ts).
  return <a href="/login?start=account" className={look}>{uiText("Create an account")}</a>;
}
