import { FREE_PROVIDERS } from "@/lib/verify/lists";

const FRONT_DESK = /^(info|iroda|office|hello|hi|kapcsolat|contact|kontakt|mail|email|titkarsag|recepcio|reception|sales|ertekesites|ajanlat|rendeles|ugyfelszolgalat|service|team)\b/;
const WRONG_DESK = /^(gdpr|dpo|privacy|adatvedelem|adatkezeles|jobs?|careers?|karrier|allas|hr|press|sajto|webmaster|hostmaster|postmaster|admin|abuse|security|billing|accounting|szamlazas|konyveles)\b/;

const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
function siteHost(website: string | null): string | null {
  try {
    return website ? bare(new URL(website).hostname) : null;
  } catch {
    return null;
  }
}
const related = (a: string, b: string) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);

// An address on neither the business's own domain nor a public mail provider often belongs to the web agency named in the footer.
export function isForeignEmail(email: string, website: string | null): boolean {
  const host = siteHost(website);
  const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();
  return !!host && !related(domain, host) && !FREE_PROVIDERS.has(domain);
}

// Best address first: the business's own domain, then a public provider, then anything else; a front desk before a person, privacy or job desks last.
export function rankEmails(emails: string[], website: string | null): string[] {
  const host = siteHost(website);
  const rank = (email: string) => {
    const at = email.lastIndexOf("@");
    const domain = email.slice(at + 1);
    const place = host && related(domain, host) ? 2 : isForeignEmail(email, website) ? 0 : 1;
    const local = email.slice(0, at);
    return place * 10 + (WRONG_DESK.test(local) ? 0 : FRONT_DESK.test(local) ? 2 : 1);
  };
  const unique = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  return unique.map((email, i) => ({ email, i, r: rank(email) })).sort((a, b) => b.r - a.r || a.i - b.i).map((x) => x.email);
}
