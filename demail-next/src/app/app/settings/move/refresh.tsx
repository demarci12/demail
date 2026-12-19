"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
// Re-reads the page while a move is working; stops when the page renders without it.
export function AutoRefresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 4000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
