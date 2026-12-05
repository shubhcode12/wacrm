import { getSessionUser } from '@/lib/auth';
import { createAdminDbClient, createServerDbClient } from '@/lib/db/server';
import type { DbClient } from '@/lib/db/builder';

export type ServerClient = DbClient & {
  auth: {
    getUser: () => Promise<{
      data: { user: Awaited<ReturnType<typeof getSessionUser>> };
      error: { message: string } | null;
    }>;
  };
};

export async function createClient(): Promise<ServerClient> {
  const user = await getSessionUser();
  const db = user ? createServerDbClient(user.id) : createAdminDbClient();

  return Object.assign(db, {
    auth: {
      getUser: async () => ({
        data: { user },
        error: user ? null : { message: 'Unauthorized' },
      }),
    },
  });
}
