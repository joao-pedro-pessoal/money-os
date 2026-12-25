/** On or off, taking effect as it says: a labelled switch the width of its line. */
export default function Toggle({ label, hint, checked, disabled = false, onChange }: {
  label: string; hint?: React.ReactNode; checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <label className="toggle-row">
      <span className="min-w-0">
        <span className="block text-sm">{label}</span>
        {hint && <span className="block text-xs text-[var(--muted)] mt-0.5">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" className="toggle" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
    </label>
  );
}
