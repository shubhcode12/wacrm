/* eslint-disable @typescript-eslint/no-explicit-any */
export type FilterOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'is'
  | 'ilike'
  | 'or'
  | 'not';

export interface QueryFilter {
  op: FilterOperator;
  column?: string;
  value: unknown;
  notOp?: string;
}

export interface OrderSpec {
  column: string;
  ascending: boolean;
}

export interface QueryDescriptor {
  kind: 'query' | 'rpc';
  table?: string;
  operation?: 'select' | 'insert' | 'update' | 'upsert' | 'delete';
  select?: string;
  count?: 'exact' | 'planned' | 'estimated';
  head?: boolean;
  filters?: QueryFilter[];
  orders?: OrderSpec[];
  limitCount?: number;
  rangeFrom?: number;
  rangeTo?: number;
  singleMode?: 'single' | 'maybeSingle' | null;
  payload?: unknown;
  onConflict?: string;
  rpcName?: string;
  rpcArgs?: Record<string, unknown>;
}

export interface DbError {
  message: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

export interface DbResult<T = unknown> {
  data: T;
  error: DbError | null;
  count?: number | null;
}

export type QueryRunner = (descriptor: QueryDescriptor) => Promise<DbResult<any>>;
