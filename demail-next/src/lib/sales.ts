import "server-only";
import { getOrgContext } from "@/lib/org";
import { currentPortal } from "@/lib/portal";
import { z } from "zod";

export function salesContact() {
  const value = process.env.DEMAIL_SUPPORT_CONTACT?.trim();
  if (!value) return null;
  if (z.string().email().safeParse(value).success) return "mailto:" + value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export async function canOrder() {
  const { role, confirmed, org } = await getOrgContext();
  return role === "owner" && confirmed && !org.via_agency && !org.agency_id && !(await currentPortal());
}
