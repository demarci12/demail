import { z } from "zod";

const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, "use a 24-hour HH:mm time");

export const campaignSettingsFields = z.object({
  name: z.string().trim().min(1).max(200),
  timezone: z.string().trim().min(1).max(64).refine((timezone) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: timezone });
      return true;
    } catch {
      return false;
    }
  }, "use a valid timezone"),
  send_days: z.number().int().min(0).max(127),
  send_start: time,
  send_end: time,
  track_opens: z.boolean(),
  track_clicks: z.boolean(),
  stop_on_reply: z.boolean(),
  skip_holidays: z.boolean(),
  esp_matching: z.boolean(),
  lead_local_time: z.boolean(),
});

export function orderedCampaignWindow({ send_start, send_end }: { send_start?: string; send_end?: string }) {
  return send_start === undefined || send_end === undefined || send_start < send_end;
}

export const campaignWindowError = "send_end must be later than send_start";
export const campaignSettings = campaignSettingsFields.refine(orderedCampaignWindow, campaignWindowError);
