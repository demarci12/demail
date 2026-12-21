"use client";
import { createContext, startTransition, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, X } from "lucide-react";
import { openNotification } from "@/app/app/notifications/actions";
import type { Database } from "@/lib/database.types";
import { useLocale, useT } from "@/lib/i18n/client";
import { renderNotification } from "@/lib/notifications";
import { createClient } from "@/lib/supabase/client";
import { openLiveChannel } from "@/lib/supabase/realtime";

type Row = Database["public"]["Tables"]["notifications"]["Row"];
const PAGE = "/app/notifications";
const TOAST_MS = 8000;
const Unread = createContext(0);

// Holds one subscription for both bells (phone and desktop header). The server count is the starting point and wins whenever it changes.
export function LiveNotifications({ userId, organizationId, unread, toasts, children }: {
  userId: string; organizationId: string; unread: number; toasts: boolean; children: ReactNode;
}) {
  const router = useRouter();
  const t = useT();
  const locale = useLocale();
  const server = `${organizationId}:${unread}`;
  const [seen, setSeen] = useState(server);
  const [count, setCount] = useState(unread);
  const [toast, setToast] = useState<Row | null>(null);
  if (seen !== server) {
    setSeen(server);
    setCount(unread);
  }

  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let latest = 0;
    // Counted again instead of added up: marking all read or a reconnect can change many rows at once.
    const recount = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        const run = ++latest;
        const { count: n, error } = await createClient().from("notifications").select("id", { count: "exact", head: true })
          .eq("user_id", userId).eq("organization_id", organizationId).is("read_at", null);
        if (!closed && run === latest && !error && n !== null) setCount(n);
      }, 300);
    };
    const changed = (row: Row) => {
      if (row.organization_id !== organizationId) return;
      recount();
      const path = window.location.pathname;
      if (path === PAGE) router.refresh();
      // An unread row is new, or more of the same event folded into it. No toast for what is already on screen.
      else if (!row.read_at && path !== row.link) setToast(row);
      if (row.read_at) setToast((shown) => (shown?.id === row.id ? null : shown));
    };
    // Realtime takes one filter per binding, so the workspace is checked in changed().
    const filter = `user_id=eq.${userId}`;
    const close = openLiveChannel(
      `notifications:${userId}:${organizationId}`,
      (channel) => channel
        .on<Row>("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter }, (p) => changed(p.new))
        .on<Row>("postgres_changes", { event: "UPDATE", schema: "public", table: "notifications", filter }, (p) => changed(p.new)),
      recount,
    );
    return () => {
      closed = true;
      if (timer) clearTimeout(timer);
      close();
    };
  }, [userId, organizationId, router]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const shown = toasts && toast?.organization_id === organizationId ? toast : null;
  const text = shown && renderNotification(t, locale, shown);
  return (
    <Unread.Provider value={count}>
      {children}
      <div role="status" className="fixed right-4 bottom-4 left-4 z-40 sm:left-auto sm:w-80">
        {shown && text && (
          <div className="flex items-start gap-1 rounded-md border border-slate-200 bg-raised p-1 shadow-lg">
            <button
              type="button"
              onClick={() => {
                setToast(null);
                startTransition(() => openNotification(shown.id));
              }}
              className="flex min-w-0 flex-1 items-start gap-2.5 rounded px-2 py-1.5 text-left text-[12.5px] hover:bg-slate-50"
            >
              <Bell aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-sky-600" />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium [overflow-wrap:anywhere] text-slate-900">{text.title}</span>
                {text.body && <span className="truncate text-slate-500">{text.body}</span>}
              </span>
            </button>
            <button type="button" onClick={() => setToast(null)} title={t("crm.dismiss")}
              className="grid size-7 shrink-0 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              <X aria-hidden="true" className="size-3.5" />
              <span className="sr-only">{t("crm.dismiss")}</span>
            </button>
          </div>
        )}
      </div>
    </Unread.Provider>
  );
}

export function NotificationBell() {
  const t = useT();
  const count = useContext(Unread);
  return (
    <Link href={PAGE} title={t("nt.title")} className="relative grid size-8 place-items-center rounded-md text-slate-500 hover:bg-slate-200/70 hover:text-slate-800">
      <Bell aria-hidden="true" className="size-4" />
      <span className="sr-only">{count > 0 ? t("nt.unreadN", { n: count }) : t("nt.title")}</span>
      {count > 0 && (
        <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-accent px-1 font-mono text-[10px] leading-none font-medium text-on-accent">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
