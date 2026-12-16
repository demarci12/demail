import { PageSkeleton } from "@/components/ui/skeleton";
import { getT } from "@/lib/i18n/server";

export default async function Loading() {
  const t = await getT();
  return <PageSkeleton variant="board" label={t("nav.deals")} />;
}
