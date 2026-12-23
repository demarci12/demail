import "server-only";
export type CrmErrorCode = "auth" | "scope" | "rate" | "provider";
const MESSAGES: Record<CrmErrorCode, string> = {
  auth: "Pipedrive refused the API token. Paste a new one.",
  scope: "The Pipedrive token is missing the required scope.",
  rate: "Pipedrive is rate limiting. Sync will retry.",
  provider: "Pipedrive did not answer. Sync will retry.",
};
export class PipedriveError extends Error {
  code: CrmErrorCode;
  status: number | null;
  constructor(code: CrmErrorCode, status: number | null = null) {
    super(MESSAGES[code]);
    this.name = "PipedriveError";
    this.code = code;
    this.status = status;
  }
}

async function pdApi(token: string, method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<unknown> {
  const sep = path.includes("?") ? "&" : "?";
  let res: Response;
  try {
    res = await fetch(`https://api.pipedrive.com/api/v1${path}${sep}api_token=${encodeURIComponent(token)}`, {
      method,
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    throw new PipedriveError("provider");
  }
  if (res.status === 401) throw new PipedriveError("auth", 401);
  if (res.status === 403) throw new PipedriveError("scope", 403);
  if (res.status === 429) throw new PipedriveError("rate", 429);
  if (!res.ok) throw new PipedriveError("provider", res.status);
  try {
    return await res.json();
  } catch {
    throw new PipedriveError("provider", res.status);
  }
}

export type PipedrivePerson = {
  id: number;
  name: string | null;
  email: { value: string; primary: boolean }[] | null;
  phone: { value: string; primary: boolean }[] | null;
  org_id: { name: string } | null;
  update_time: string | null;
};

function asPersons(data: unknown): { persons: PipedrivePerson[]; nextStart: number | null } {
  const d = (data ?? {}) as { data?: unknown; additional_data?: { pagination?: { next_start?: number; more_items_in_collection?: boolean } } };
  const persons = Array.isArray(d.data) ? (d.data as PipedrivePerson[]).filter((p) => typeof p?.id === "number") : [];
  const pg = d.additional_data?.pagination;
  const nextStart = pg?.more_items_in_collection && typeof pg.next_start === "number" ? pg.next_start : null;
  return { persons, nextStart };
}

export async function checkToken(token: string): Promise<void> {
  await pdApi(token, "GET", "/users/me");
}

export function mapPipedrivePerson(p: PipedrivePerson): { email: string | null; firstName: string | null; lastName: string | null; company: string | null; phone: string | null } {
  const emails = (p.email ?? []).filter((e) => e.value);
  const primaryEmail = emails.find((e) => e.primary)?.value ?? emails[0]?.value ?? null;
  const phones = (p.phone ?? []).filter((ph) => ph.value);
  const primaryPhone = phones.find((ph) => ph.primary)?.value ?? phones[0]?.value ?? null;
  const nameParts = (p.name ?? "").trim().split(/\s+/);
  const firstName = nameParts.length > 1 ? nameParts.slice(0, -1).join(" ") : nameParts[0] || null;
  const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : null;
  return {
    email: primaryEmail ? primaryEmail.trim().toLowerCase().slice(0, 320) : null,
    firstName: firstName ? firstName.slice(0, 200) : null,
    lastName: lastName ? lastName.slice(0, 200) : null,
    company: p.org_id?.name ? p.org_id.name.slice(0, 200) : null,
    phone: primaryPhone ? primaryPhone.slice(0, 60) : null,
  };
}

export async function searchPersonsSince(token: string, sinceIso: string, start = 0): Promise<{ persons: PipedrivePerson[]; nextStart: number | null }> {
  const data = await pdApi(token, "GET", `/persons?since_timestamp=${encodeURIComponent(sinceIso)}&sort=update_time+ASC&limit=100&start=${start}`);
  return asPersons(data);
}

export async function findPersonByEmail(token: string, email: string): Promise<number | null> {
  const data = await pdApi(token, "GET", `/persons/search?term=${encodeURIComponent(email)}&fields=email&limit=1`);
  const d = (data ?? {}) as { data?: { items?: { item?: { id?: unknown } }[] } };
  const id = d.data?.items?.[0]?.item?.id;
  return typeof id === "number" ? id : null;
}

export async function createPerson(token: string, props: { email: string; firstName: string | null; lastName: string | null; phone: string | null; company: string | null }): Promise<number> {
  const name = [props.firstName, props.lastName].filter(Boolean).join(" ") || props.email;
  const body: Record<string, unknown> = {
    name,
    email: [{ value: props.email, primary: true }],
  };
  if (props.phone) body.phone = [{ value: props.phone, primary: true }];
  const data = (await pdApi(token, "POST", "/persons", body)) as { data?: { id?: unknown } };
  const id = data.data?.id;
  if (typeof id === "number") return id;
  throw new PipedriveError("provider");
}

export async function createNote(token: string, personId: number, note: { body: string }): Promise<void> {
  await pdApi(token, "POST", "/notes", { content: note.body, person_id: personId });
}
