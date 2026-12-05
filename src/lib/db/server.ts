import { DbClient } from './builder';
import { executeQuery } from './query-executor';

export function createServerDbClient(userId: string): DbClient {
  return new DbClient((descriptor) => executeQuery(descriptor, userId));
}

export function createAdminDbClient(): DbClient {
  return new DbClient((descriptor) => executeQuery(descriptor, null));
}
