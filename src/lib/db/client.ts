/* eslint-disable @typescript-eslint/no-explicit-any */
import { DbClient } from './builder';
import type { DbResult, QueryDescriptor } from './types';

async function runClientQuery(descriptor: QueryDescriptor): Promise<DbResult<any>> {
  try {
    const res = await fetch('/api/db', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(descriptor),
    });
    const json = (await res.json()) as DbResult<any>;
    if (!res.ok && !json.error) {
      return {
        data: null,
        error: { message: `Request failed with status ${res.status}` },
      };
    }
    return json;
  } catch (err: any) {
    return {
      data: null,
      error: { message: err?.message ?? 'Network error' },
    };
  }
}

let cachedClient: DbClient | null = null;

export function createClient(): DbClient {
  if (!cachedClient) {
    cachedClient = new DbClient(runClientQuery);
  }
  return cachedClient;
}
