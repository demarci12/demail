// Region/City names only, the same rule as public.is_timezone: abbreviations and bare offsets have no reliable meaning.
const NAME = /^[A-Za-z][A-Za-z_]*(\/[A-Za-z_-]+){1,2}$/;

// The IANA name to store, or null when it is not one. Spaces and letter case are forgiven.
export function normalizeTimezone(value: string | null | undefined): string | null {
  const name = (value ?? "").trim().replace(/\s+/g, "_");
  if (name.toUpperCase() === "UTC") return "UTC";
  if (name.length > 64 || !NAME.test(name) || /^(posix|right)\//i.test(name)) return null;
  try {
    const resolved = new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
    return name === name.toLowerCase() || name === name.toUpperCase() ? resolved : name;
  } catch {
    return null;
  }
}

export type TimezoneState = "known" | "guessed" | "missing";
type ContactZone = { timezone?: string | null; timezone_guess?: string | null };
export function timezoneState(c: ContactZone): TimezoneState {
  return c.timezone ? "known" : c.timezone_guess ? "guessed" : "missing";
}

// The clock a lead's send window is read on. Must match reserve_campaign_send and claim_campaign_work.
export function leadTimezone(campaign: { timezone: string; lead_local_time?: boolean }, contact: ContactZone): string {
  return (campaign.lead_local_time && (contact.timezone || contact.timezone_guess)) || campaign.timezone;
}

export function timezoneNames(): string[] {
  return ["UTC", ...Intl.supportedValuesOf("timeZone").filter((name) => name !== "UTC" && NAME.test(name))];
}
