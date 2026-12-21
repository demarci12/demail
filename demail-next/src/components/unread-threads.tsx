"use client";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { openLiveChannel } from "@/lib/supabase/realtime";

// The sidebar's unread conversations number, live on every page. The server count is the starting point and wins whenever it changes.
export function UnreadThreads({ organizationId, unread }: { organizationId: string; unread: number }) {
  const server = `${organizationId}:${unread}`;
  const [seen, setSeen] = useState(server);
  const [count, setCount] = useState(unread);
  if (seen !== server) {
    setSeen(server);
    setCount(unread);
  }

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let latest = 0;
    // A sync can touch many conversations at once, so one count runs per second at most.
    const recount = () => {
      if (timer) return;
      timer = setTimeout(async () => {
        timer = null;
        const run = ++latest;
        const { count: n, error } = await createClient().from("threads").select("id", { count: "exact", head: true })
          .eq("organization_id", organizationId).eq("status", "open").eq("is_unread", true);
        if (!closed && run === latest && !error && n !== null) setCount(n);
      }, 1000);
    };
    const close = openLiveChannel(
      `unread-threads:${organizationId}`,
      (channel) => channel.on("postgres_changes", { event: "*", schema: "public", table: "threads", filter: `organization_id=eq.${organizationId}` }, recount),
      recount,
    );
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      close();
    };
  }, [organizationId]);

  if (count === 0) return null;
  return <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-[11px] leading-[18px] font-medium text-on-accent tabular-nums">{count}</span>;
}
