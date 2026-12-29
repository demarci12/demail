import { getOrgContext } from "@/lib/org";
import ImportWizard from "./import-wizard";

export default async function ImportPage() {
  const { org, user } = await getOrgContext();
  return <ImportWizard key={org.id + user.id} workspace={org.id} actor={user.id} />;
}
