// What a workspace can post to Slack. The database checks the same list.
export const SLACK_EVENTS = ["reply", "interested", "meeting", "mailbox", "campaign", "deal", "form"] as const;
export type SlackEvent = (typeof SLACK_EVENTS)[number];

export const pickSlackEvents = (values: readonly unknown[]): SlackEvent[] => SLACK_EVENTS.filter((e) => values.includes(e));

const PATH_RE = /^\/services\/[A-Za-z0-9]{1,40}\/[A-Za-z0-9]{1,40}\/[A-Za-z0-9]{1,100}$/;

// The one address shape Slack gives an incoming webhook. Rebuilt from its checked path, so nothing else in the input survives.
export function checkSlackUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.host !== "hooks.slack.com" || url.username || url.password || url.search || url.hash) return null;
  return PATH_RE.test(url.pathname) ? `https://hooks.slack.com${url.pathname}` : null;
}
