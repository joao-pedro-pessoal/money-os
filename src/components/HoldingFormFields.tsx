"use client";

import { useText } from "@/components/useText";
import PlaylistPicker from "@/components/PlaylistPicker";
import { useState } from "react";
import {
  ASSET_TYPES,
  annualYieldLabel,
  DIRECTIONS,
  RISK_LEVELS,
  TIME_HORIZONS,
  EXPECTED_RETURNS,
  LIQUIDITY_LEVELS,
} from "@/lib/portfolio/tags";
import { isManuallyValued } from "@/lib/portfolio/valuation";

/**
 * The parts of the position form that depend on the asset type.
 *
 * A stablecoin is 1:1 and capital-stable, so asking for an entry price, a
 * direction, a risk level or a playlist is noise — those are filled in
 * automatically via hidden inputs. The annual-rate field appears only for types
 * that have an income model, and is named after the one they have: a dividend
 * yield on an ETF, a coupon on a bond, an APR on staking. This is why this
 * slice of the form is a client component while the rest of the page stays
 * server-rendered — the label has to follow the type as you change it.
 */
export default function HoldingFormFields({
  defaultAssetType = "",
  defaultDirection = "long",
  defaultApr = "",
  defaultRisk = "",
  defaultTimeHorizon = "",
  defaultExpectedReturn = "",
  defaultLiquidity = "",
  playlistOptions = [],
  defaultPlaylistIds = [],
  showPriceFields = true,
}: {
  defaultAssetType?: string;
  defaultDirection?: string;
  defaultApr?: string;
  defaultRisk?: string;
  defaultTimeHorizon?: string;
  defaultExpectedReturn?: string;
  defaultLiquidity?: string;
  playlistOptions?: { id: string; name: string }[];
  /** The playlists it is in already, when editing. */
  defaultPlaylistIds?: string[];
  showPriceFields?: boolean;
}) {
  const uiText = useText();
  const [assetType, setAssetType] = useState(defaultAssetType);
  const isStable = assetType === "stablecoin" || assetType === "cash";
  const yieldLabel = annualYieldLabel(assetType);
  const handValued = isManuallyValued(assetType);

  return (
    <>
      <div className="flex flex-col sm:flex-row gap-2">
        <select
          aria-label={uiText("Asset type")}
          name="assetType"
          className="input"
          value={assetType}
          onChange={(e) => setAssetType(e.target.value)}
        >
          <option value="">{uiText("Asset type — unset")}</option>
          {ASSET_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {uiText(t.label)}
            </option>
          ))}
        </select>
        {!isStable && (
          <select aria-label={uiText("Direction")} name="direction" className="input" defaultValue={defaultDirection}>
            {DIRECTIONS.map((d) => (
              <option key={d.value} value={d.value}>
                {uiText(d.label ?? "")}
              </option>
            ))}
          </select>
        )}
      </div>

      {isStable && (
        <>
          {/* 1:1 by definition — no entry price to ask for. */}
          <input type="hidden" name="direction" value="long" />
          {showPriceFields && <>
            <input type="hidden" name="avgEntryPrice" value="1" />
            <input type="hidden" name="currentPrice" value="1" />
          </>}
          <input type="hidden" name="timeHorizon" value={defaultTimeHorizon} />
          <input type="hidden" name="riskLevel" value="low" />
          <input type="hidden" name="liquidity" value="high" />
          <input type="hidden" name="expectedReturn" value="conservative" />
          <p className="text-xs text-[var(--muted)]">{uiText("Stablecoin: priced 1:1, so no entry price, risk or playlist is needed — just the amount you hold.")}</p>
        </>
      )}

      {!isStable && (
        <>
          {showPriceFields && (
            <>
            <div className="flex gap-2">
              <input
                aria-label={handValued ? uiText("What you paid") : uiText("Avg entry price")}
                name="avgEntryPrice"
                type="number"
                step="0.0001"
                placeholder={handValued ? uiText("What you paid") : uiText("Avg entry price")}
                className="input"
                required
              />
              <input
                aria-label={handValued ? uiText("What it is worth now") : uiText("Current price")}
                name="currentPrice"
                type="number"
                step="0.0001"
                placeholder={handValued ? uiText("What it is worth now") : uiText("Current price")}
                className="input"
              />
            </div>
            <p className="text-xs text-[var(--muted)]">{uiText("Leave the current price blank to use the entry price as an estimate until you add a valuation.")}</p>
            </>
          )}
          {showPriceFields && handValued && (
            <p className="text-xs text-[var(--muted)]">{uiText("No market prices this, so its value is what you enter, dated today. For one flat, painting, watch or car, use quantity 1 and whole amounts; for startup shares, the number of shares and the price per share of the last round. The app will ask you to look at the value again when it gets old.")}</p>
          )}

          {playlistOptions.length > 0 && <PlaylistPicker playlists={playlistOptions} selected={defaultPlaylistIds} />}

          <div className="pt-1 text-xs text-[var(--muted)]">{uiText("Asset allocation tags (optional)")}</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select aria-label={uiText("Risk")} name="riskLevel" className="input" defaultValue={defaultRisk}>
              <option value="">{uiText("Risk — unset")}</option>
              {RISK_LEVELS.map((r) => (
                <option key={r.value} value={r.value}>
                  {uiText(r.label ?? "")}
                </option>
              ))}
            </select>
            <select aria-label={uiText("Time horizon")} name="timeHorizon" className="input" defaultValue={defaultTimeHorizon}>
              <option value="">{uiText("Time horizon — unset")}</option>
              {TIME_HORIZONS.map((t) => (
                <option key={t.value} value={t.value}>
                  {uiText(t.label)}
                </option>
              ))}
            </select>
            <select aria-label={uiText("Expected return")} name="expectedReturn" className="input" defaultValue={defaultExpectedReturn}>
              <option value="">{uiText("Expected return — unset")}</option>
              {EXPECTED_RETURNS.map((r) => (
                <option key={r.value} value={r.value}>
                  {uiText(r.label ?? "")}
                </option>
              ))}
            </select>
            <select aria-label={uiText("Liquidity")} name="liquidity" className="input" defaultValue={defaultLiquidity}>
              <option value="">{uiText("Liquidity — unset")}</option>
              {LIQUIDITY_LEVELS.map((l) => (
                <option key={l.value} value={l.value}>
                  {uiText(l.label ?? "")}
                </option>
              ))}
            </select>
          </div>
        </>
      )}

      {yieldLabel && (
        <label className="block text-xs">
          <span className="text-[var(--muted)]">{uiText(yieldLabel ?? "")} %</span>
          <input
            name="apr"
            type="number"
            step="0.0001"
            defaultValue={defaultApr}
            placeholder={uiText("e.g. 4.5 for 4.5% a year")}
            className="input mt-1"
          />
        </label>
      )}
    </>
  );
}
