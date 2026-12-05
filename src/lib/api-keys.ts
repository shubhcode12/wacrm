import { createHash } from 'crypto'
import { getCollection } from '@/lib/mongodb'

/**
 * API keys let other apps (e.g. a booking system) send through a user's
 * WhatsApp connection. Keys never expire; delete the row to revoke one.
 * Only the SHA-256 hash is stored, so a leaked database doesn't leak keys.
 */
export interface ApiKeyDoc {
  id: string
  user_id: string
  name: string
  key_hash: string
  created_at: string
  last_used_at: string | null
}

// Keys are created by scripts/create-api-key.mjs (same format and hash).
const hash = (key: string) => createHash('sha256').update(key).digest('hex')

/** Returns the owning user id for a `Bearer wsp_…` header, or null. */
export async function userIdForApiKey(authorization: string | null): Promise<string | null> {
  const key = authorization?.match(/^Bearer\s+(wsp_[a-f0-9]{48})$/)?.[1]
  if (!key) return null
  const keys = await getCollection<ApiKeyDoc>('api_keys')
  const doc = await keys.findOneAndUpdate(
    { key_hash: hash(key) },
    { $set: { last_used_at: new Date().toISOString() } },
  )
  return doc?.user_id ?? null
}
