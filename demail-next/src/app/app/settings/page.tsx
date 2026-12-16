import { redirect } from "next/navigation";

// Settings opens on the member's own profile, the one tab everyone can change.
export default function SettingsIndex() {
  redirect("/app/settings/profile");
}
