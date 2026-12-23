"use client";

﻿"use client";
import { useText } from "@/components/useText";
import { useState, useTransition } from "react";
import { setTradeClassification } from "@/actions/investmentActivity";
import PlaylistPicker from "./PlaylistPicker";
import { TRADE_CLASSIFICATION_FIELDS } from "@/lib/trading/classification";
import { annualYieldLabel, tagLabel } from "@/lib/portfolio/tags";
import type { TradeHistoryRow } from "@/lib/trading/filter";

export default function TradeRowTags({ id, classification: c, playlists }: {
  id: string; classification: TradeHistoryRow['classification']; playlists: { id: string; name: string }[];
}) {
  const uiText = useText();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [assetType, setAssetType] = useState(c?.assetType ?? "");
  const rateLabel = annualYieldLabel(assetType);
  return <details className="min-w-48 whitespace-normal">
    <summary className="cursor-pointer text-[var(--accent-text)]">{c ? uiText("Edit tags") : uiText("Add tags")}</summary>
    {c && <p className="text-xs"><span translate="no">{uiText([tagLabel(c.riskLevel, 'risk'), tagLabel(c.timeHorizon, 'timeHorizon'), ...c.playlistNames].filter(Boolean).join(' / ') ?? "")}</span></p>}
    {c?.sharedFrom && <p className="text-xs text-[var(--muted)]">{uiText("From another fill of the same trade.")}</p>}
    <form action={(data) => startTransition(async () => {
      setMessage("");
      try { await setTradeClassification(data); setMessage("Saved"); }
      catch (error) { setMessage(error instanceof Error ? error.message : "Could not save."); }
    })} className="space-y-2 mt-2">
      <input type="hidden" name="activityId" value={id} />
      {TRADE_CLASSIFICATION_FIELDS.map(field => <label key={field.name} className="block text-xs">
        {uiText(field.label ?? "")}
        <select name={field.name} aria-label={field.label} className="input text-xs"
          {...(field.name === 'assetType' ? { value: assetType, onChange: (e: React.ChangeEvent<HTMLSelectElement>) => setAssetType(e.target.value) } : { defaultValue: c?.[field.name] ?? '' })}>
          <option value="">{uiText("Unset")}</option>
          {field.options.map(option => <option key={option.value} value={option.value}>{uiText(option.label ?? "")}</option>)}
        </select>
      </label>)}
      {rateLabel && <label className="block text-xs">{uiText(rateLabel ?? "")}<input name="apr" type="number" min="0" max="99999" step="0.001" defaultValue={c?.apr ?? ''} className="input" /></label>}
      <PlaylistPicker playlists={playlists} selected={c?.playlistIds ?? []} compact />
      <label className="block text-xs">{uiText("Notes")}<textarea name="notes" aria-label={uiText("Trade notes")} maxLength={10000} defaultValue={c?.notes ?? ''} className="input" /></label>
      <button type="submit" disabled={pending} className="btn text-xs">{pending ? uiText("Saving...") : uiText("Save")}</button>
      <span role="status" className="block text-xs">{uiText(message ?? "")}</span>
      <p className="text-xs text-[var(--muted)]">{uiText("Saved on this fill. The other fills of the same order, and the fills that close what it opened, share it unless they have their own.")}</p>
    </form>
  </details>;
}
