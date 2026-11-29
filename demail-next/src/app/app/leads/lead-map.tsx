"use client";
import { useEffect, useRef } from "react";

type Pin = { id: string; name: string; lat: number; lng: number; score: number };
type LeafletMap = { remove(): void; fitBounds(b: [number, number][], o?: object): void; setView(c: [number, number], z: number): void };
type Leaflet = {
  map(el: HTMLElement): LeafletMap & { addLayer(l: unknown): void };
  tileLayer(url: string, o: object): { addTo(m: unknown): void };
  circleMarker(c: [number, number], o: object): { bindPopup(t: HTMLElement): unknown; addTo(m: unknown): void };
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
export function LeadMap({ pins, center }: { pins: Pin[]; center: [number, number] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let map: LeafletMap | null = null;
    let cancelled = false;
    load()
      .then((L) => {
        if (cancelled || !ref.current) return;
        const m = L.map(ref.current);
        map = m;
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(m);
        m.setView(center, 13);
        for (const p of pins) {
          const color = p.score >= 70 ? "#059669" : p.score >= 40 ? "#d97706" : "#64748b";
          const pop = document.createElement("span");
          pop.textContent = `${p.name} (${p.score})`;
          const marker = L.circleMarker([p.lat, p.lng], { radius: 7, color, fillColor: color, fillOpacity: 0.8 });
          marker.bindPopup(pop);
          marker.addTo(m);
        }
        if (pins.length > 1) m.fitBounds(pins.map((p) => [p.lat, p.lng]), { padding: [20, 20] });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [pins, center]);
  return <div ref={ref} className="h-72 w-full rounded-lg border border-slate-200" role="img" aria-label="Map of the found places" />;
}
