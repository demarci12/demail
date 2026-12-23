import "server-only";
export type CrmErrorCode = "auth" | "scope" | "rate" | "provider";
const MESSAGES: Record<CrmErrorCode, string> = {
  auth: "Zoho refused the token. Reconnect the integration.",
  scope: "The Zoho token is missing the required scope.",
  rate: "Zoho is rate limiting. Sync will retry.",
  provider: "Zoho did not answer. Sync will retry.",
};
export class ZohoError extends Error {
  code: CrmErrorCode;
  status: number | null;
  constructor(code: CrmErrorCode, status: number | null = null) {
    super(MESSAGES[code]);
    this.name = "ZohoError";
    this.code = code;
    this.status = status;
  }
}

// The Zoho API domain varies by data-centre; stored in portal_id column.
function base(apiDomain: string) {
  return `${apiDomain.replace(/\/$/, "")}/crm/v5`;
}

async function zohoApi(token: string, apiDomain: string, method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${base(apiDomain)}${path}`, {
      method,
      headers: { Authorization: `Zoho-oauthtoken ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    throw new ZohoError("provider");
  }
  if (res.status === 401) throw new ZohoError("auth", 401);
  if (res.status === 403) throw new ZohoError("scope", 403);
  if (res.status === 429) throw new ZohoError("rate", 429);
  if (!res.ok) throw new ZohoError("provider", res.status);
  try {
    return await res.json();
  } catch {
    throw new ZohoError("provider", res.status);
  }
}

export type ZohoContact = {
  id: string;
  Email: string | null;
  First_Name: string | null;
  Last_Name: string | null;
  Account_Name: { name: string } | null;
  Phone: string | null;
  Modified_Time: string | null;
};

function asContacts(data: unknown): { contacts: ZohoContact[]; hasMore: boolean } {
  const d = (data ?? {}) as { data?: unknown; info?: { more_records?: boolean } };
  const contacts = Array.isArray(d.data) ? (d.data as ZohoContact[]).filter((c) => typeof c?.id === "string") : [];
  return { contacts, hasMore: !!(d.info?.more_records) };
}

export async function checkToken(token: string, apiDomain: string): Promise<void> {
  await zohoApi(token, apiDomain, "GET", "/Contacts?fields=Email&per_page=1");
}

// OAuth exchange; returns access_token, refresh_token and api_domain.
export async function exchangeCode(code: string, codeVerifier: string, redirectUri: string): Promise<{ accessToken: string; refreshToken: string; apiDomain: string }> {
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
    client_id: process.env.ZOHO_CLIENT_ID ?? "",
    client_secret: process.env.ZOHO_CLIENT_SECRET ?? "",
  });
  let res: Response;
  try {
    res = await fetch("https://accounts.zoho.com/oauth/v2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: params.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ZohoError("provider");
  }
  if (!res.ok) throw new ZohoError(res.status === 401 ? "auth" : "provider", res.status);
  const json = (await res.json()) as { access_token?: string; refresh_token?: string; api_domain?: string };
  if (!json.access_token) throw new ZohoError("auth");
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token ?? "",
    apiDomain: json.api_domain ?? "https://www.zohoapis.com",
  };
}

export async function refreshAccessToken(refreshToken: string): Promise<{ accessToken: string; apiDomain: string }> {
  const params = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: process.env.ZOHO_CLIENT_ID ?? "",
    client_secret: process.env.ZOHO_CLIENT_SECRET ?? "",
  });
  let res: Response;
  try {
    res = await fetch("https://accounts.zoho.com/oauth/v2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: params.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ZohoError("provider");
  }
  if (res.status === 401) throw new ZohoError("auth", 401);
  if (!res.ok) throw new ZohoError("provider", res.status);
  const json = (await res.json()) as { access_token?: string; api_domain?: string };
  if (!json.access_token) throw new ZohoError("auth");
  return { accessToken: json.access_token, apiDomain: json.api_domain ?? "https://www.zohoapis.com" };
}

export async function searchContactsSince(token: string, apiDomain: string, sinceIso: string, page = 1): Promise<{ contacts: ZohoContact[]; hasMore: boolean }> {
  // Zoho coerced-ISO needs date only for modified_since header.
  const data = await zohoApi(token, apiDomain, "GET", `/Contacts?fields=Email,First_Name,Last_Name,Account_Name,Phone,Modified_Time&sort_by=Modified_Time&sort_order=asc&per_page=200&page=${page}&modified_since=${encodeURIComponent(sinceIso)}`);
  return asContacts(data);
}

export async function findContactByEmail(token: string, apiDomain: string, email: string): Promise<string | null> {
  const data = await zohoApi(token, apiDomain, "GET", `/Contacts/search?email=${encodeURIComponent(email)}&fields=id`);
  return asContacts(data).contacts[0]?.id ?? null;
}

export async function upsertContact(token: string, apiDomain: string, props: { email: string; firstName: string | null; lastName: string | null; phone: string | null }): Promise<string> {
  const body = { data: [{ Email: props.email, First_Name: props.firstName, Last_Name: props.lastName || props.email, Phone: props.phone }] };
  const data = (await zohoApi(token, apiDomain, "POST", "/Contacts/upsert", body)) as { data?: { details?: { id?: string }; code?: string }[] };
  const id = data.data?.[0]?.details?.id;
  if (typeof id === "string") return id;
  throw new ZohoError("provider");
}

export async function createNote(token: string, apiDomain: string, contactId: string, note: { body: string }): Promise<void> {
  await zohoApi(token, apiDomain, "POST", "/Notes", { data: [{ Note_Title: "Reply received in Demail", Note_Content: note.body, Parent_Id: contactId, se_module: "Contacts" }] });
}
