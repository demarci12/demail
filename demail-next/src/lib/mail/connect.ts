import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { displayName, nameFromEmail } from "@/lib/input";
import { sealOAuthCredentials } from "@/lib/mail/credentials";
import type { OAuthProvider, TokenSet } from "@/lib/mail/oauth";

type Profile = { email: string; accountId: string | null; name: string | null };

export class ConnectLinkUnavailable extends Error {}

export async function storeConnectedMailbox(
  admin: SupabaseClient<Database>,
  { orgId, provider, tokens, profile, createdBy, linkId }: {
    orgId: string;
    provider: OAuthProvider;
    tokens: TokenSet & { refresh_token: string };
    profile: Profile;
    createdBy: string | null;
    linkId?: string;
  },
) {
  const { data, error } = await admin.rpc("save_oauth_mailbox", {
    p_org: orgId,
    p_provider: provider,
    p_provider_account: profile.accountId,
    p_email: profile.email,
    p_name: displayName(profile.name, nameFromEmail(profile.email), 200),
    p_creator: createdBy,
    p_ciphertext: sealOAuthCredentials(tokens),
    p_scopes: tokens.scope,
    p_expires_at: new Date(tokens.expires_at).toISOString(),
    p_link: linkId,
  });
  if (error?.code === "PT410" || (linkId && error?.code === "PT403")) throw new ConnectLinkUnavailable();
  if (error || !data) throw new Error("Could not save OAuth mailbox");
  return data;
}
