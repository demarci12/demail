"use client";

import { useState } from "react";
import { Field, Input, Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { tLabel } from "@/lib/i18n";
import { geoapifyCategories } from "@/lib/leads/geoapify";
import { overtureCategories } from "@/lib/leads/overture-categories";
import { GOOGLE_COST_CENTS, LEAD_CATEGORY_OPTIONS } from "@/lib/leads/places";

export function SearchFilters({ initialCategory, initialProvider, geoapifyEnabled, googleEnabled, overtureEnabled }: {
  initialCategory: string;
  initialProvider?: string;
  geoapifyEnabled: boolean;
  googleEnabled: boolean;
  overtureEnabled: boolean;
}) {
  const t = useT();
  const hasPreset = LEAD_CATEGORY_OPTIONS.some(([value]) => value === initialCategory);
  const [category, setCategory] = useState(hasPreset ? initialCategory : "custom");
  // The best free source that knows this kind of business.
  const best = (value: string) => overtureEnabled && overtureCategories(value) ? "overture" : geoapifyEnabled && geoapifyCategories(value) ? "geoapify" : "overpass";
  const [provider, setProvider] = useState(() => {
    if (initialProvider === "google" && googleEnabled) return "google";
    if (initialProvider === "overpass") return "overpass";
    if (initialProvider === "geoapify" && geoapifyEnabled && geoapifyCategories(initialCategory)) return "geoapify";
    return best(initialCategory);
  });
  const custom = category === "custom";
  const geoapifyFits = !!geoapifyCategories(category);

  return (
    <>
      <Field label={t("lf.category")}>
        <Select name={custom ? undefined : "category"} value={category} onChange={(event) => {
          const value = event.target.value;
          setCategory(value);
          if ((provider === "geoapify" && !geoapifyCategories(value)) || (provider === "overture" && !overtureCategories(value))) setProvider(best(value));
        }}>
          {LEAD_CATEGORY_OPTIONS.map(([value]) => <option key={value} value={value}>{tLabel(t, "lf.cat", value)}</option>)}
          <option value="custom">{t("lf.catOther")}</option>
        </Select>
      </Field>
      {custom && (
        <Field label={provider === "google" ? t("lf.customGoogle") : t("lf.customTag")}>
          <Input name="category" required maxLength={120} defaultValue={hasPreset ? "" : initialCategory} placeholder={provider === "google" ? t("lf.customGoogleHint") : "craft=plumber"} />
        </Field>
      )}
      <Field label={t("lf.source")}>
        <Select name="provider" value={provider} onChange={(event) => setProvider(event.target.value)}>
          {overtureEnabled && <option value="overture" disabled={!overtureCategories(category)}>{t("lf.overture")}</option>}
          {geoapifyEnabled && <option value="geoapify" disabled={!geoapifyFits}>Geoapify Places</option>}
          <option value="overpass">{t("lf.osm")}</option>
          {googleEnabled && <option value="google">{t("lf.google", { n: GOOGLE_COST_CENTS })}</option>}
        </Select>
      </Field>
      <p className="-mt-1 text-[12px] text-slate-500">{t(provider === "overture" ? "lf.hint.overture" : provider === "geoapify" ? "lf.hint.geoapify" : provider === "google" ? "lf.hint.google" : "lf.hint.osm")}</p>
      {provider === "google" && (
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" name="accept_cost" required className="wb-check mt-0.5" />
          <span>{t("lf.accept", { n: GOOGLE_COST_CENTS })}</span>
        </label>
      )}
    </>
  );
}
