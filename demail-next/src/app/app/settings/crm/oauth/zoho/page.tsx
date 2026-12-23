import { handleZohoCallback } from "../../actions-zoho";
import { redirect } from "next/navigation";

export default async function ZohoOAuthCallbackPage({ searchParams }: { searchParams: Promise<{ code?: string; state?: string; error?: string }> }) {
  const { code, state, error } = await searchParams;
  if (error || !code || !state) {
    return redirect(`/app/settings/crm?tab=zoho&error=${encodeURIComponent(error ?? "Zoho did not authorize. Try again.")}`);
  }
  return handleZohoCallback(code, state);
}
