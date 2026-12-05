/* eslint-disable @typescript-eslint/no-explicit-any */
import { createClient as createDbClient } from '@/lib/db/client';
import type { DbClient } from '@/lib/db/builder';

async function fetchCurrentUser() {
  try {
    const res = await fetch('/api/auth/me', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return data.user ?? null;
  } catch {
    return null;
  }
}

export type BrowserClient = DbClient & {
  auth: {
    getUser: () => Promise<{ data: { user: any }; error: null }>;
    getSession: () => Promise<{ data: { session: { user: any } | null }; error: null }>;
  };
};

export function createClient(): BrowserClient {
  const db = createDbClient();
  return Object.assign(db, {
    auth: {
      getUser: async () => {
        const user = await fetchCurrentUser();
        return { data: { user }, error: null };
      },
      getSession: async () => {
        const user = await fetchCurrentUser();
        return { data: { session: user ? { user } : null }, error: null };
      },
    },
  });
}
