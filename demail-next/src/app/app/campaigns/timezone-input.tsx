"use client";
import { useEffect, useRef } from "react";
import { Input } from "@/components/ui/input";

// A new campaign starts on the reader's own time zone, read from the browser, unless they already typed one.
export function TimezoneInput({ defaultValue, guess }: { defaultValue: string; guess: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector("input");
    if (!guess || !el || el.value !== defaultValue) return;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone) el.value = zone;
  }, [guess, defaultValue]);
  return <span ref={ref} className="contents"><Input name="timezone" required defaultValue={defaultValue} /></span>;
}
