"use client";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/client";
import { MAX_RADIUS_M, parseSearchCoordinates } from "@/lib/leads/places";

type Pin = { id: string; name: string; lat: number; lng: number; score: number };
type LeafletMap = { remove(): void; fitBounds(b: unknown, o?: object): void; setView(c: [number, number], z: number): void; getCenter(): { lat: number; lng: number; wrap(): { lat: number; lng: number } } };
type SearchCircle = { addTo(m: LeafletMap): void; getBounds(): unknown; remove(): void };
type Leaflet = {
  map(el: HTMLElement): LeafletMap & { addLayer(l: unknown): void };
  tileLayer(url: string, o: object): { addTo(m: unknown): void };
  circle(c: [number, number], o: object): SearchCircle;
  circleMarker(c: [number, number], o: object): { bindPopup(t: HTMLElement): unknown; addTo(m: unknown): void; remove(): void };
};
declare global {
  interface Window {
    L?: Leaflet;
  }
}

const VERSION = "1.9.4";
const CSS = { href: `https://unpkg.com/leaflet@${VERSION}/dist/leaflet.css`, integrity: "sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" };
const JS = { src: `https://unpkg.com/leaflet@${VERSION}/dist/leaflet.js`, integrity: "sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" };

function load(): Promise<Leaflet> {
  if (window.L) return Promise.resolve(window.L);
  return new Promise((resolve, reject) => {
    const link = document.createElement("link");
    Object.assign(link, { rel: "stylesheet", crossOrigin: "", ...CSS });
    document.head.append(link);
    const s = document.createElement("script");
    Object.assign(s, { crossOrigin: "", ...JS });
    s.onload = () => (window.L ? resolve(window.L) : reject(new Error("Leaflet did not load")));
    s.onerror = () => reject(new Error("Leaflet did not load"));
    document.head.append(s);
  });
}

// Pins coloured by score on OpenStreetMap tiles. The attribution control stays on, as the tile terms require.
export function LeadMap({ pins, center, radiusM, searchFormId, savedPlace }: {
  pins: Pin[]; center: [number, number]; radiusM?: number; searchFormId?: string; savedPlace?: string;
}) {
  const t = useT();
  const [latitude, longitude] = center;
  const [live, setLive] = useState<{ L: Leaflet; map: LeafletMap } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const pickCenter = useRef<(() => void) | null>(null);
  const [mapStatus, setMapStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  useEffect(() => {
    let map: LeafletMap | null = null;
    let unbind: (() => void) | undefined;
    let cancelled = false;
    const center: [number, number] = [latitude, longitude];
    load()
      .then((L) => {
        if (cancelled || !ref.current) return;
        const m = L.map(ref.current);
        map = m;
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
        m.setView(center, radiusM ? 13 : 5);
        let area: SearchCircle | undefined;
        const showArea = (point: [number, number], radius: number) => {
          area?.remove();
          area = L.circle(point, { radius, color: "#0f766e", weight: 2, fillOpacity: 0.1, interactive: false });
          area.addTo(m);
          m.fitBounds(area.getBounds(), { padding: [24, 24], maxZoom: 16 });
        };
        if (radiusM) {
          showArea(center, radiusM);
        }
        const form = searchFormId ? document.getElementById(searchFormId) : null;
        const place = form?.querySelector<HTMLInputElement>('input[name="place"]');
        const radius = form?.querySelector<HTMLInputElement>('input[name="radius_km"]');
        if (place && radius) {
          const preview = () => {
            area?.remove();
            const point = place.value.trim() === savedPlace ? center : parseSearchCoordinates(place.value);
            const meters = Math.round(radius.valueAsNumber * 1000);
            if (point && meters >= 100 && meters <= MAX_RADIUS_M) showArea(point, meters);
          };
          pickCenter.current = () => {
            const { lat, lng } = m.getCenter().wrap();
            place.value = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
            preview();
          };
          place.addEventListener("change", preview);
          radius.addEventListener("change", preview);
          unbind = () => {
            place.removeEventListener("change", preview);
            radius.removeEventListener("change", preview);
            pickCenter.current = null;
          };
        }
        setLive({ L, map: m });
        setMapStatus("ready");
      })
      .catch(() => { if (!cancelled) setMapStatus("unavailable"); });
    return () => {
      cancelled = true;
      unbind?.();
      map?.remove();
    };
  }, [latitude, longitude, radiusM, searchFormId, savedPlace]);

  // Drawn apart from the map, so new scores recolor the pins without moving the view. The page remounts this component for another search.
  const drawn = JSON.stringify(pins);
  useEffect(() => {
    if (!live) return;
    const markers = (JSON.parse(drawn) as Pin[]).map((p) => {
      const color = p.score >= 70 ? "#059669" : p.score >= 40 ? "#d97706" : "#64748b";
      const pop = document.createElement("div");
      const name = document.createElement("strong");
      name.textContent = p.name;
      const details = document.createElement("a");
      details.href = `#lead-${encodeURIComponent(p.id)}`;
      details.className = "mt-1 block";
      details.textContent = t("lf.pin", { n: p.score });
      pop.append(name, details);
      const marker = live.L.circleMarker([p.lat, p.lng], { radius: 7, color, fillColor: color, fillOpacity: 0.8 });
      marker.bindPopup(pop);
      marker.addTo(live.map);
      return marker;
    });
    return () => markers.forEach((m) => m.remove());
  }, [live, drawn, t]);
  return (
    <>
      <div className="relative isolate">
        <div ref={ref} className="h-72 w-full bg-slate-100 lg:h-[28rem]" role="region" aria-label={t("lf.map")} />
        {mapStatus !== "ready" && (
          <div role="status" className="pointer-events-none absolute inset-0 grid place-items-center px-4 text-center text-sm text-slate-600">
            {mapStatus === "loading" ? t("lf.mapLoading") : t("lf.mapDown")}
          </div>
        )}
      </div>
      {searchFormId && mapStatus === "ready" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-2 text-sm">
          <span className="text-slate-600">{t("lf.mapPan")}</span>
          <button type="button" onClick={() => pickCenter.current?.()}
            className="rounded-md border border-slate-300 px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-50">
            {t("lf.mapUse")}
          </button>
        </div>
      )}
    </>
  );
}
