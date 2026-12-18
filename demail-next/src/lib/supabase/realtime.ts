import type { RealtimeChannel } from "@supabase/supabase-js";
import { createClient } from "./client";

let serial = 0;

// Opens a Realtime channel and returns its cleanup. onSubscribed also runs after every reconnect (again = true), because
// changes made while the socket was down are not replayed.
export function openLiveChannel(name: string, bind: (channel: RealtimeChannel) => RealtimeChannel, onSubscribed?: (again: boolean) => void): () => void {
  const supabase = createClient();
  let channel: RealtimeChannel | null = null;
  let closed = false;
  let joined = false;
  const open = () => {
    if (closed) return;
    // supabase.channel() hands back a channel of the same name that is still closing, which then never joins; a fresh name avoids that.
    channel = bind(supabase.channel(`${name}:${++serial}`)).subscribe((status) => {
      if (closed || status !== "SUBSCRIBED") return;
      onSubscribed?.(joined);
      joined = true;
    });
  };
  // The session token has to be in place before joining, or row level security treats the socket as signed out.
  supabase.realtime.setAuth().then(open, open);
  return () => {
    closed = true;
    if (channel) void supabase.removeChannel(channel);
  };
}
