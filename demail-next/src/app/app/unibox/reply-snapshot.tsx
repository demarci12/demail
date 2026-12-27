"use client";
import { useState } from "react";

// A realtime refresh must not silently retarget a reply that is being written.
export function ReplySnapshot({ latest, count, warning, accept }: {
  latest: string; count: number; warning: string; accept: string;
}) {
  const [observed, setObserved] = useState({ latest, count });
  const changed = latest !== observed.latest || count !== observed.count;
  return (
    <>
      <input type="hidden" name="latest_message_id" value={observed.latest} />
      <input type="hidden" name="message_count" value={observed.count} />
      {changed && <div role="alert" className="text-sm text-amber-800">
        {warning}{" "}
        <button type="button" className="underline" onClick={() => setObserved({ latest, count })}>{accept}</button>
      </div>}
    </>
  );
}
