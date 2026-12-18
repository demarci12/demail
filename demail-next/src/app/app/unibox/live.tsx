"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { openLiveChannel } from "@/lib/supabase/realtime";
// Refreshes the server-rendered page when threads or messages change; RLS decides what the socket may see.
export function UniboxLive({ organizationId }: { organizationId: string }) {
  const router = useRouter();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        router.refresh();
      }, 1000);
    };
    const filter = `organization_id=eq.${organizationId}`;
    const close = openLiveChannel(
      `unibox:${organizationId}`,
      (channel) => channel
        .on("postgres_changes", { event: "*", schema: "public", table: "threads", filter }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "thread_messages", filter }, refresh),
      (again) => {
        if (again) refresh();
      },
    );
    return () => {
      if (timer) clearTimeout(timer);
      close();
    };
  }, [organizationId, router]);
  return null;
}
