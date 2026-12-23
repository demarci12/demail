import { redirect } from "next/navigation";
import { currentPortal } from "@/lib/portal";
import { salesContact } from "@/lib/sales";
import { getLocale, getT } from "@/lib/i18n/server";
import { Landing } from "./landing";

export async function generateMetadata() {
  const hu = (await getLocale()) === "hu";
  return {
    title: hu ? "Demail | Ügyfélszerzés AI-val" : "Demail | AI-powered cold email outreach",
    description: (await getT())("lp.intro"),
  };
}

export default async function Home() {
  if (await currentPortal()) redirect("/login");
  return <Landing contact={salesContact()} />;
}
