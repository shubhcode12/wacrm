import { createAdminDbClient } from '@/lib/db/server';
import type { DbClient } from '@/lib/db/builder';

let _adminClient: DbClient | null = null;

export function supabaseAdmin(): DbClient {
  if (!_adminClient) {
    _adminClient = createAdminDbClient();
  }
  return _adminClient;
}
