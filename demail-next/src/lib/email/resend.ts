import "server-only";
import { Resend } from "resend";
import { serverEnv } from "@/lib/env";
export type OutgoingMail = {
  from: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  text: string;
  html?: string;
  unsubscribeUrl: string;
  oneClickUrl: string;
  idempotencyKey: string;
  ref?: string;
};
export type SendOutcome =
  | { ok: true; id: string }
  | { ok: false; retryable: boolean; message: string; rejected?: boolean };
let client: Resend | null = null;
// Campaign mail carries List-Unsubscribe and the RFC 8058 one-click header.
export async function sendMail(mail: OutgoingMail): Promise<SendOutcome> {
  client ??= new Resend(serverEnv().RESEND_API_KEY);
  try {
    const { data, error } = await client.emails.send(
      {
        from: mail.from,
        to: [mail.to],
        replyTo: mail.replyTo ?? undefined,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        // System mail (form notices, double opt-in links) passes no unsubscribe address and gets no header.
        headers: mail.oneClickUrl || mail.ref
          ? {
              ...(mail.oneClickUrl ? { "List-Unsubscribe": `<${mail.oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : {}),
              ...(mail.ref ? { "X-Demail-Ref": mail.ref } : {}),
            }
          : undefined,
      },
      { idempotencyKey: mail.idempotencyKey },
    );
    if (error || !data) {
      const code = error?.statusCode ?? null;
      const retryable = code === null || code === 429 || code >= 500 || error?.name === "concurrent_idempotent_requests";
      return { ok: false, retryable, rejected: code === 429 && error?.name !== "concurrent_idempotent_requests", message: error?.message ?? "Resend returned no id" };
    }
    return { ok: true, id: data.id };
  } catch (e) {
    return { ok: false, retryable: true, message: e instanceof Error ? e.message : "Network error" };
  }
}
