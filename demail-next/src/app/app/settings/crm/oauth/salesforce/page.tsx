import { handleSalesforceCallback } from "../../actions-salesforce";
import { redirect } from "next/navigation";

export default async function SalesforceOAuthCallbackPage({ searchParams }: { searchParams: Promise<{ code?: string; state?: string; error?: string }> }) {
  const { code, state, error } = await searchParams;
  if (error || !code || !state) {
    return redirect(`/app/settings/crm?tab=salesforce&error=${encodeURIComponent(error ?? "Salesforce did not authorize. Try again.")}`);
  }
  return handleSalesforceCallback(code, state);
}
