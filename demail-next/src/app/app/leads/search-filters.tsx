"use client";

import { useState } from "react";
import { Field, Input, Select } from "@/components/ui/input";
import { GOOGLE_COST_CENTS } from "@/lib/leads/places";

const categories = [
  ["shops", "Shops"],
  ["shop=bakery", "Bakeries"],
  ["restaurants", "Restaurants and cafés"],
  ["offices", "Offices"],
  ["craft", "Trades and crafts"],
  ["healthcare", "Healthcare"],
  ["hotels", "Hotels and accommodation"],
  ["beauty", "Beauty and hair salons"],
  ["automotive", "Automotive"],
] as const;

export function SearchFilters({ initialCategory, initialProvider, geoapifyEnabled, googleEnabled }: {
  initialCategory: string;
  initialProvider?: string;
  geoapifyEnabled: boolean;
  googleEnabled: boolean;
}) {
  const hasPreset = categories.some(([value]) => value === initialCategory);
  const [category, setCategory] = useState(hasPreset ? initialCategory : "custom");
  const [provider, setProvider] = useState(() => {
    if (initialProvider === "google" && googleEnabled) return "google";
    if (initialProvider === "overpass") return "overpass";
    return geoapifyEnabled && hasPreset ? "geoapify" : "overpass";
  });
  const custom = category === "custom";

  return (
    <>
      <Field label="Category">
        <Select name={custom ? undefined : "category"} value={category} onChange={(event) => {
          const value = event.target.value;
          setCategory(value);
          if (value === "custom" && provider === "geoapify") setProvider("overpass");
        }}>
          {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          <option value="custom">Other category</option>
        </Select>
      </Field>
      {custom && (
        <Field label={provider === "google" ? "Business category" : "OpenStreetMap tag"}>
          <Input name="category" required maxLength={120} defaultValue={hasPreset ? "" : initialCategory} placeholder={provider === "google" ? "Heating repair" : "craft=plumber"} />
        </Field>
      )}
      <Field label="Source">
        <Select name="provider" value={provider} onChange={(event) => setProvider(event.target.value)}>
          {geoapifyEnabled && <option value="geoapify" disabled={custom}>Geoapify Places</option>}
          <option value="overpass">OpenStreetMap (free)</option>
          {googleEnabled && <option value="google">Google Places (about {GOOGLE_COST_CENTS} US cents per search, estimate)</option>}
        </Select>
      </Field>
      {provider === "google" && (
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" name="accept_cost" required className="mt-0.5" />
          <span>I accept the estimated cost of about {GOOGLE_COST_CENTS} US cents for this search.</span>
        </label>
      )}
    </>
  );
}
