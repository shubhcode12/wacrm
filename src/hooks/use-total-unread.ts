"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const POLL_INTERVAL_MS = 5000;

export function useTotalUnread(): number {
  const [total, setTotal] = useState(0);

  useEffect(() => {
    const db = createClient();
    let cancelled = false;

    const load = async () => {
      const { data, error } = await db
        .from("conversations")
        .select("id, unread_count");
      if (cancelled || error || !data) return;

      let sum = 0;
      for (const row of data as { id: string; unread_count: number }[]) {
        if ((row.unread_count ?? 0) > 0) sum += 1;
      }
      setTotal(sum);
    };

    void load();
    const timer = setInterval(load, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return total;
}
