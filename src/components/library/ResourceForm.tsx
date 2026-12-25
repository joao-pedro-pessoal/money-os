"use client";

import { useText } from "@/components/useText";
import { useState } from "react";
import {
  RESOURCE_TYPES,
  LEVELS,
  PROGRESS_UNITS,
  defaultUnitFor,
  requiresUrl,
  isRelevant,
  type ResourceType,
} from "@/lib/library/types";

interface Category {
  id: string;
  name: string;
  subtags: { id: string; name: string }[];
}

/**
 * One form that changes shape with the type.
 *
 * A podcast is never asked for an ISBN and a book is never asked for a
 * channel. The alternative — every field always visible — is how a form starts
 * feeling like a database table someone forgot to design.
 */
export default function ResourceForm({
  categories,
  action,
}: {
  categories: Category[];
  action: (formData: FormData) => void;
}) {
  const uiText = useText();
  const [type, setType] = useState<ResourceType>("BOOK");
  const [unit, setUnit] = useState(defaultUnitFor("BOOK"));
  const [chosenCategories, setChosenCategories] = useState<string[]>([]);

  function pickType(next: ResourceType) {
    setType(next);
    setUnit(defaultUnitFor(next));
  }

  const toggleCategory = (id: string) =>
    setChosenCategories((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  const shows = (field: string) => isRelevant(type, field);

  return (
    <form action={action} className="space-y-4 max-w-2xl">
      <div className="flex gap-1 flex-wrap">
        {RESOURCE_TYPES.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => pickType(t.value)}
            className="badge border text-xs"
            style={{
              borderColor: type === t.value ? "var(--accent)" : "var(--border)",
              color: type === t.value ? "var(--accent-text)" : "var(--muted)",
            }}
          >
            {t.singular}
          </button>
        ))}
      </div>
      <input type="hidden" name="type" value={type} />
      <p className="text-xs text-[var(--muted)]">
        {RESOURCE_TYPES.find((t) => t.value === type)!.help}
      </p>

      <input aria-label={uiText("Title")} name="title" placeholder={uiText("Title")} className="input" required />
      <input
        aria-label={uiText("Author, channel, host, professor or institution")}
        name="creator"
        placeholder={uiText("Author, channel, host, professor or institution")}
        className="input"
        required
      />
      <textarea aria-label={uiText("What it is")} name="description" placeholder={uiText("What it is")} rows={3} className="input" />

      <div>
        <input
          aria-label={requiresUrl(type) ? uiText("Official link (required)") : uiText("Official link (optional)")}
          name="externalUrl"
          type="url"
          placeholder={requiresUrl(type) ? uiText("Official link (required)") : uiText("Official link (optional)")}
          className="input"
          required={requiresUrl(type)}
        />
        {requiresUrl(type) && (
          <p className="text-xs text-[var(--muted)] mt-1">{uiText("The app stores metadata and progress, never the media — so a ")}{type.toLowerCase()}{uiText(" needs somewhere to point.")}</p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <select aria-label={uiText("Level")} name="level" className="input" defaultValue="BEGINNER">
          {LEVELS.map((l) => (
            <option key={l.value} value={l.value}>
              {uiText(l.label ?? "")}
            </option>
          ))}
        </select>
        <input aria-label={uiText("Language (optional)")} name="language" placeholder={uiText("Language (optional)")} className="input" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <select
          aria-label={uiText("Unit")}
          name="progressUnit"
          value={unit}
          onChange={(e) => setUnit(e.target.value as typeof unit)}
          className="input"
        >
          {PROGRESS_UNITS.map((u) => (
            <option key={u.value} value={u.value}>{uiText("Track in ")}{uiText(u.label ?? "")}
            </option>
          ))}
        </select>
        <input
          aria-label={uiText("Total (pages, minutes, lessons)")}
          name="totalUnits"
          type="number"
          step="0.01"
          min="0"
          placeholder={uiText("Total (pages, minutes, lessons)")}
          className="input"
        />
      </div>

      {/* Type-specific fields. Nothing irrelevant is even rendered, so nothing
          irrelevant can be submitted. */}
      {shows("isbn13") && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input aria-label={uiText("ISBN-13 (optional)")} name="isbn13" placeholder={uiText("ISBN-13 (optional)")} className="input" />
          <input
            aria-label={uiText("Pages (optional)")}
            name="pageCount"
            type="number"
            min="0"
            placeholder={uiText("Pages (optional)")}
            className="input"
          />
          <input aria-label={uiText("Cover image URL")} name="coverUrl" type="url" placeholder={uiText("Cover image URL")} className="input" />
          <input aria-label={uiText("Translator (optional)")} name="translator" placeholder={uiText("Translator (optional)")} className="input" />
          {/* Your copy. Two editions of the same work differ in translation,
              publisher and page count without being different books. */}
          <input aria-label={uiText("Translation (optional)")} name="translation" placeholder={uiText("Translation (optional)")} className="input" />
          <input aria-label={uiText("Edition (optional)")} name="edition" placeholder={uiText("Edition (optional)")} className="input" />
          <input aria-label={uiText("Publisher (optional)")} name="publisher" placeholder={uiText("Publisher (optional)")} className="input" />
          <div className="sm:col-span-2">
            <input
              aria-label={uiText("Affiliate link (optional)")}
              name="affiliateUrl"
              type="url"
              placeholder={uiText("Affiliate link (optional)")}
              className="input"
            />
            <p className="text-xs text-[var(--muted)] mt-1">{uiText("Rendered with ")}<span className="font-mono">{uiText("sponsored nofollow")}</span>{uiText(", so it declares itself as a paid link.")}</p>
          </div>
        </div>
      )}

      {(shows("platform") || shows("durationMinutes")) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {shows("platform") && (
            <input aria-label={uiText("Platform (YouTube, Spotify…)")} name="platform" placeholder={uiText("Platform (YouTube, Spotify…)")} className="input" />
          )}
          {shows("durationMinutes") && (
            <input
              aria-label={uiText("Duration in minutes")}
              name="durationMinutes"
              type="number"
              min="0"
              placeholder={uiText("Duration in minutes")}
              className="input"
            />
          )}
          {shows("channelName") && <input aria-label={uiText("Channel")} name="channelName" placeholder={uiText("Channel")} className="input" />}
          {shows("hostName") && <input aria-label={uiText("Host")} name="hostName" placeholder={uiText("Host")} className="input" />}
          {shows("guestName") && <input aria-label={uiText("Guest")} name="guestName" placeholder={uiText("Guest")} className="input" />}
        </div>
      )}

      {shows("institution") && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input aria-label={uiText("University or institution")} name="institution" placeholder={uiText("University or institution")} className="input" />
          <input aria-label={uiText("Instructor")} name="instructor" placeholder={uiText("Instructor")} className="input" />
          <input
            aria-label={uiText("Lessons (optional)")}
            name="lessonCount"
            type="number"
            min="0"
            placeholder={uiText("Lessons (optional)")}
            className="input"
          />
          <input
            aria-label={uiText("Estimated hours")}
            name="estimatedHours"
            type="number"
            step="0.5"
            min="0"
            placeholder={uiText("Estimated hours")}
            className="input"
          />
        </div>
      )}

      <div>
        <div className="text-xs text-[var(--muted)] mb-2">{uiText("Categories — the same set for every type")}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1">
          {categories.map((c) => (
            <label key={c.id} className="flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                name="categoryIds"
                value={c.id}
                checked={chosenCategories.includes(c.id)}
                onChange={() => toggleCategory(c.id)}
              />
              <span className="truncate"><span translate="no">{c.name}</span></span>
            </label>
          ))}
        </div>
      </div>

      {/* Subtags appear only for chosen categories: a subtag belongs to one,
          and the detail page groups them that way. */}
      {chosenCategories.length > 0 && (
        <div className="space-y-2">
          {categories
            .filter((c) => chosenCategories.includes(c.id))
            .map((c) => (
              <div key={c.id}>
                <div className="text-xs text-[var(--muted)] mb-1"><span translate="no">{c.name}</span></div>
                <div className="flex gap-2 flex-wrap">
                  {c.subtags.map((s) => (
                    <label key={s.id} className="flex items-center gap-1 text-xs">
                      <input type="checkbox" name="subtagIds" value={s.id} />
                      <span><span translate="no">{s.name}</span></span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
        </div>
      )}

      <textarea
        aria-label={uiText("Why it's worth learning from (optional)")}
        name="whyLearn"
        rows={2}
        placeholder={uiText("Why it's worth learning from (optional)")}
        className="input"
      />
      <textarea aria-label={uiText("Main lessons (optional)")} name="lessons" rows={3} placeholder={uiText("Main lessons (optional)")} className="input" />

      <button type="submit" className="btn w-full">{uiText("Add to the library")}</button>
    </form>
  );
}
