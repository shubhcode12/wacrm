"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Message, Conversation } from "@/types";

interface RealtimeEvent<T> {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: T;
  old: Partial<T>;
}

interface UseRealtimeOptions {
  channelName: string;
  onMessageEvent?: (event: RealtimeEvent<Message>) => void;
  onConversationEvent?: (event: RealtimeEvent<Conversation>) => void;
  enabled?: boolean;
}

const POLL_INTERVAL_MS = 3000;

export function useRealtime({
  channelName,
  onMessageEvent,
  onConversationEvent,
  enabled = true,
}: UseRealtimeOptions) {
  const [isConnected, setIsConnected] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const onMessageRef = useRef(onMessageEvent);
  const onConversationRef = useRef(onConversationEvent);
  useEffect(() => {
    onMessageRef.current = onMessageEvent;
    onConversationRef.current = onConversationEvent;
  });

  useEffect(() => {
    if (!enabled) {
      setIsConnected(false);
      return;
    }

    const db = createClient();
    let cancelled = false;
    let initialized = false;
    const seenMessages = new Map<string, string>();
    const seenConversations = new Map<string, string>();

    const poll = async () => {
      try {
        const [msgRes, convRes] = await Promise.all([
          onMessageRef.current
            ? db
                .from("messages")
                .select("*")
                .order("created_at", { ascending: false })
                .limit(50)
            : Promise.resolve({ data: null, error: null }),
          onConversationRef.current
            ? db
                .from("conversations")
                .select("*")
                .order("updated_at", { ascending: false })
                .limit(50)
            : Promise.resolve({ data: null, error: null }),
        ]);

        if (cancelled) return;
        setIsConnected(true);

        if (msgRes.data && Array.isArray(msgRes.data)) {
          const rows = [...(msgRes.data as Message[])].reverse();
          for (const msg of rows) {
            const sig = `${msg.status}:${msg.content_text ?? ""}`;
            const prev = seenMessages.get(msg.id);
            if (!prev) {
              seenMessages.set(msg.id, sig);
              if (initialized) {
                onMessageRef.current?.({
                  eventType: "INSERT",
                  new: msg,
                  old: {},
                });
              }
            } else if (prev !== sig) {
              seenMessages.set(msg.id, sig);
              if (initialized) {
                onMessageRef.current?.({
                  eventType: "UPDATE",
                  new: msg,
                  old: { id: msg.id },
                });
              }
            }
          }
        }

        if (convRes.data && Array.isArray(convRes.data)) {
          for (const conv of convRes.data as Conversation[]) {
            const sig = `${conv.updated_at}:${conv.unread_count}:${conv.status}`;
            const prev = seenConversations.get(conv.id);
            if (!prev) {
              seenConversations.set(conv.id, sig);
              if (initialized) {
                onConversationRef.current?.({
                  eventType: "INSERT",
                  new: conv,
                  old: {},
                });
              }
            } else if (prev !== sig) {
              seenConversations.set(conv.id, sig);
              if (initialized) {
                onConversationRef.current?.({
                  eventType: "UPDATE",
                  new: conv,
                  old: { id: conv.id },
                });
              }
            }
          }
        }

        initialized = true;
      } catch {
        if (!cancelled) setIsConnected(false);
      }
    };

    void poll();
    timerRef.current = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setIsConnected(false);
    };
  }, [channelName, enabled]);

  const unsubscribe = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
      setIsConnected(false);
    }
  }, []);

  return { isConnected, unsubscribe };
}
