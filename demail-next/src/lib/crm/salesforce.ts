import "server-only";
export type CrmErrorCode = "auth" | "scope" | "rate" | "provider";
const MESSAGES: Record<CrmErrorCode, string> = {
  auth: "Salesforce refused the token. Reconnect the integration.",
  scope: "The Salesforce token is missing the required scope.",
  rate: "Salesforce is rate limiting. Sync will retry.",
  provider: "Salesforce did not answer. Sync will retry.",
};
export class SalesforceError extends Error {
  code: CrmErrorCode;
  status: number | null;
  constructor(code: CrmErrorCode, status: number | null = null) {
    super(MESSAGES[code]);
    this.name = "SalesforceError";
    this.code = code;
    this.status = status;
  }
}

// Salesforce REST base URL is per-instance, stored in the connection portal_id column.
function base(instanceUrl: string) {
  return `${instanceUrl.replace(/\/$/, "")}/services/data/v59.0`;
}

async function sfApi(token: string, instanceUrl: string, method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(`${base(instanceUrl)}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
  } catch {
    throw new SalesforceError("provider");
  }
  if (res.status === 401) throw new SalesforceError("auth", 401);
  if (res.status === 403) throw new SalesforceError("scope", 403);
  if (res.status === 429) throw new SalesforceError("rate", 429);
  if (!res.ok) throw new SalesforceError("provider", res.status);
  if (res.status === 204) return null;
  try {
    return await res.json();
  } catch {
    throw new SalesforceError("provider", res.status);
  }
}

export type SalesforceRecord = { Id: string; Email: string | null; FirstName: string | null; LastName: string | null; Company?: string | null; AccountId?: string | null; Phone: string | null; Title: string | null; SystemModstamp: string | null };

function asRecords(data: unknown): { records: SalesforceRecord[]; nextUrl: string | null } {
  const d = (data ?? {}) as { records?: unknown; nextRecordsUrl?: unknown };
  const records = Array.isArray(d.records) ? (d.records as SalesforceRecord[]).filter((r) => typeof r?.Id === "string") : [];
  const nextUrl = typeof d.nextRecordsUrl === "string" ? d.nextRecordsUrl : null;
  return { records, nextUrl };
}

// SOQL fields for Contact and Lead. We always try Contact first, then Lead.
const CONTACT_FIELDS = "Id,Email,FirstName,LastName,Account.Name,Phone,Title,SystemModstamp";
const LEAD_FIELDS = "Id,Email,FirstName,LastName,Company,Phone,Title,SystemModstamp";

export async function checkToken(token: string, instanceUrl: string): Promise<void> {
  await sfApi(token, instanceUrl, "GET", "/sobjects/Contact/describe?fields=Id");
}

// Exchange the OAuth code for tokens; returns access_token, refresh_token and instance_url.
export async function exchangeCode(code: string, codeVerifier: string, redirectUri: string): Promise<{ accessToken: string; refreshToken: string; instanceUrl: string }> {
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
    client_id: process.env.SALESFORCE_CLIENT_ID ?? "",
    client_secret: process.env.SALESFORCE_CLIENT_SECRET ?? "",
  });
  let res: Response;
  try {
    res = await fetch("https://login.salesforce.com/services/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: params.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new SalesforceError("provider");
  }
  if (!res.ok) throw new SalesforceError(res.status === 401 ? "auth" : "provider", res.status);
  const json = (await res.json()) as { access_token?: string; refresh_token?: string; instance_url?: string };
  if (!json.access_token || !json.instance_url) throw new SalesforceError("auth");
  return { accessToken: json.access_token, refreshToken: json.refresh_token ?? "", instanceUrl: json.instance_url };
}

export async function refreshAccessToken(refreshToken: string, instanceUrl: string): Promise<string> {
  const params = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: process.env.SALESFORCE_CLIENT_ID ?? "",
    client_secret: process.env.SALESFORCE_CLIENT_SECRET ?? "",
  });
  let res: Response;
  try {
    res = await fetch(`${instanceUrl}/services/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: params.toString(),
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new SalesforceError("provider");
  }
  if (res.status === 401) throw new SalesforceError("auth", 401);
  if (!res.ok) throw new SalesforceError("provider", res.status);
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new SalesforceError("auth");
  return json.access_token;
}

export async function queryContactsSince(token: string, instanceUrl: string, sinceIso: string, nextUrl?: string | null): Promise<{ records: SalesforceRecord[]; nextUrl: string | null }> {
  if (nextUrl) {
    const data = await sfApi(token, instanceUrl, "GET", nextUrl.replace(/.*\/services\/data\/v\d+\.\d+/, ""));
    return asRecords(data);
  }
  const soql = `SELECT ${CONTACT_FIELDS} FROM Contact WHERE SystemModstamp > ${sinceIso} ORDER BY SystemModstamp ASC LIMIT 200`;
  const data = await sfApi(token, instanceUrl, "GET", `/query?q=${encodeURIComponent(soql)}`);
  return asRecords(data);
}

export async function queryLeadsSince(token: string, instanceUrl: string, sinceIso: string, nextUrl?: string | null): Promise<{ records: SalesforceRecord[]; nextUrl: string | null }> {
  if (nextUrl) {
    const data = await sfApi(token, instanceUrl, "GET", nextUrl.replace(/.*\/services\/data\/v\d+\.\d+/, ""));
    return asRecords(data);
  }
  const soql = `SELECT ${LEAD_FIELDS} FROM Lead WHERE SystemModstamp > ${sinceIso} AND IsConverted = false ORDER BY SystemModstamp ASC LIMIT 200`;
  const data = await sfApi(token, instanceUrl, "GET", `/query?q=${encodeURIComponent(soql)}`);
  return asRecords(data);
}

export async function findContactId(token: string, instanceUrl: string, email: string): Promise<string | null> {
  const soql = `SELECT Id FROM Contact WHERE Email = '${email.replace(/'/g, "\\'")}' LIMIT 1`;
  const data = await sfApi(token, instanceUrl, "GET", `/query?q=${encodeURIComponent(soql)}`);
  return asRecords(data).records[0]?.Id ?? null;
}

export async function upsertContact(token: string, instanceUrl: string, props: { email: string; firstName: string | null; lastName: string | null; phone: string | null; title: string | null }): Promise<string> {
  // Upsert by Email using the external ID field (requires Email as external ID in org, fallback to create).
  const body = { Email: props.email, FirstName: props.firstName, LastName: props.lastName, Phone: props.phone, Title: props.title };
  const cleanBody = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null && v !== undefined));
  try {
    const data = (await sfApi(token, instanceUrl, "POST", "/sobjects/Contact", cleanBody)) as { id?: string };
    if (typeof data?.id === "string") return data.id;
    throw new SalesforceError("provider");
  } catch (e) {
    if (!(e instanceof SalesforceError) || e.status !== 400) throw e;
    const id = await findContactId(token, instanceUrl, props.email);
    if (!id) throw new SalesforceError("provider");
    return id;
  }
}

export async function createTask(token: string, instanceUrl: string, whoId: string, note: { timestamp: string; body: string }): Promise<void> {
  await sfApi(token, instanceUrl, "POST", "/sobjects/Task", {
    WhoId: whoId,
    Subject: "Reply received in Demail",
    Description: note.body,
    ActivityDate: note.timestamp.slice(0, 10),
    Status: "Completed",
    TaskSubtype: "Email",
  });
}
