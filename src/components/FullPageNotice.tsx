/** A whole screen with one thing to say and one way on, for when no page can be drawn. */
export default function FullPageNotice({ title, text, action }: { title: string; text: string; action: React.ReactNode }) {
  return (
    <main className="min-h-dvh grid place-items-center p-6">
      <div className="card p-8 w-full max-w-md space-y-3">
        <p className="text-sm text-[var(--muted)]" translate="no">Money OS</p>
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="text-sm text-[var(--muted)] leading-relaxed">{text}</p>
        <div className="pt-3">{action}</div>
      </div>
    </main>
  );
}
