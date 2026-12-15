import { getT } from "@/lib/i18n/server";
import { UniboxPlaceholder, UniboxShell, type UniboxSearch } from "./shell";

export default async function UniboxPage({ searchParams }: { searchParams: Promise<UniboxSearch> }) {
  const sp = await searchParams;
  const t = await getT();
  return (
    <UniboxShell sp={sp}>
      <UniboxPlaceholder text={t("ub.select")} />
    </UniboxShell>
  );
}
