"use client";

import { useState } from "react";
import { Field, Input, Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { tLabel } from "@/lib/i18n";
import { geoapifyCategories } from "@/lib/leads/geoapify";
import { GOOGLE_COST_CENTS, LEAD_CATEGORY_OPTIONS } from "@/lib/leads/places";

export function SearchFilters({ initialCategory, initialProvider, geoapifyEnabled, googleEnabled }: {
  initialCategory: string;
  initialProvider?: string;
  geoapifyEnabled: boolean;
  googleEnabled: boolean;
}) {
  const t = useT();
  const hasPreset = LEAD_CATEGORY_OPTIONS.some(([value]) => value === initialCategory);
  const [category, setCategory] = useState(hasPreset ? initialCategory : "custom");
  const [provider, setProvider] = useState(() => {
    if (initialProvider === "google" && googleEnabled) return "google";
    if (initialProvider === "overpass") return "overpass";
    return geoapifyEnabled && geoapifyCategories(initialCategory) ? "geoapify" : "overpass";
  });
  const custom = category === "custom";
  const geoapifyFits = !!geoapifyCategories(category);

  return (
    <>
      <Field label={t("lf.category")}>
        <Select name={custom ? undefined : "category"} value={category} onChange={(event) => {
          const value = event.target.value;
          setCategory(value);
          if (!geoapifyCategories(value) && provider === "geoapify") setProvider("overpass");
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
          {geoapifyEnabled && <option value="geoapify" disabled={!geoapifyFits}>Geoapify Places</option>}
          <option value="overpass">{t("lf.osm")}</option>
          {googleEnabled && <option value="google">{t("lf.google", { n: GOOGLE_COST_CENTS })}</option>}
        </Select>
        <span className="mt-1 block text-[12px] text-slate-500">{t(provider === "geoapify" ? "lf.hint.geoapify" : provider === "google" ? "lf.hint.google" : "lf.hint.osm")}</span>
      </Field>
      {provider === "google" && (
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" name="accept_cost" required className="wb-check mt-0.5" />
          <span>{t("lf.accept", { n: GOOGLE_COST_CENTS })}</span>
        </label>
      )}
    </>
  );
}
