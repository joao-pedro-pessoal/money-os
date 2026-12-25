"use client";

/** Asks for the same address again: the proxy keeps it while the notice is shown. */
export default function ReloadButton({ label }: { label: string }) {
  return <button type="button" className="btn" onClick={() => window.location.reload()}>{label}</button>;
}
