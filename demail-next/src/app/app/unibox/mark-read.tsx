"use client";
import { useEffect } from "react";
import { markThreadRead } from "./actions";
export function MarkRead({ threadId, lastMessageAt }: { threadId: string; lastMessageAt: string }) {
  useEffect(() => {
    void markThreadRead(threadId, lastMessageAt);
  }, [threadId, lastMessageAt]);
  return null;
}
