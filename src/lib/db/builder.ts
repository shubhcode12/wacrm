/* eslint-disable @typescript-eslint/no-explicit-any */
import type {
  DbResult,
  OrderSpec,
  QueryDescriptor,
  QueryFilter,
  QueryRunner,
} from './types';

class QueryBuilder<T = any> implements PromiseLike<DbResult<T>> {
  private descriptor: QueryDescriptor;
  private runner: QueryRunner;

  constructor(table: string, runner: QueryRunner) {
    this.runner = runner;
    this.descriptor = {
      kind: 'query',
      table,
      operation: 'select',
      filters: [],
      orders: [],
      singleMode: null,
    };
  }

  select(
    columns = '*',
    options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }
  ): QueryBuilder<any[]> {
    // When called after insert/update/upsert/delete, keep the mutation operation
    // and just attach the returning select clause.
    if (!this.descriptor.operation || this.descriptor.operation === 'select') {
      this.descriptor.operation = 'select';
    }
    this.descriptor.select = columns;
    if (options?.count) this.descriptor.count = options.count;
    if (options?.head) this.descriptor.head = options.head;
    return this as unknown as QueryBuilder<any[]>;
  }

  insert(values: object | object[]): this {
    this.descriptor.operation = 'insert';
    this.descriptor.payload = values;
    return this;
  }

  update(values: object): this {
    this.descriptor.operation = 'update';
    this.descriptor.payload = values;
    return this;
  }

  upsert(
    values: object | object[],
    options?: { onConflict?: string; ignoreDuplicates?: boolean }
  ): this {
    this.descriptor.operation = 'upsert';
    this.descriptor.payload = values;
    if (options?.onConflict) {
      this.descriptor.onConflict = options.onConflict;
    }
    return this;
  }

  delete(): this {
    this.descriptor.operation = 'delete';
    return this;
  }

  private addFilter(filter: QueryFilter): this {
    this.descriptor.filters = [...(this.descriptor.filters ?? []), filter];
    return this;
  }

  eq(column: string, value: unknown): this {
    return this.addFilter({ op: 'eq', column, value });
  }

  neq(column: string, value: unknown): this {
    return this.addFilter({ op: 'neq', column, value });
  }

  gt(column: string, value: unknown): this {
    return this.addFilter({ op: 'gt', column, value });
  }

  gte(column: string, value: unknown): this {
    return this.addFilter({ op: 'gte', column, value });
  }

  lt(column: string, value: unknown): this {
    return this.addFilter({ op: 'lt', column, value });
  }

  lte(column: string, value: unknown): this {
    return this.addFilter({ op: 'lte', column, value });
  }

  in(column: string, values: unknown[]): this {
    return this.addFilter({ op: 'in', column, value: values });
  }

  is(column: string, value: null | boolean): this {
    return this.addFilter({ op: 'is', column, value });
  }

  ilike(column: string, pattern: string): this {
    return this.addFilter({ op: 'ilike', column, value: pattern });
  }

  or(expr: string): this {
    return this.addFilter({ op: 'or', value: expr });
  }

  not(column: string, operator: string, value: unknown): this {
    return this.addFilter({ op: 'not', column, notOp: operator, value });
  }

  filter(column: string, operator: string, value: unknown): this {
    const normalizedCol = column.replace(/->>?/g, '.');
    if (operator === 'eq') {
      return this.eq(normalizedCol, value);
    }
    if (operator === 'neq') {
      return this.neq(normalizedCol, value);
    }
    if (operator === 'is') {
      return this.is(normalizedCol, value as null | boolean);
    }
    return this.addFilter({ op: 'eq', column: normalizedCol, value });
  }

  order(column: string, options?: { ascending?: boolean }): this {
    const spec: OrderSpec = {
      column,
      ascending: options?.ascending ?? true,
    };
    this.descriptor.orders = [...(this.descriptor.orders ?? []), spec];
    return this;
  }

  limit(count: number): this {
    this.descriptor.limitCount = count;
    return this;
  }

  range(from: number, to: number): this {
    this.descriptor.rangeFrom = from;
    this.descriptor.rangeTo = to;
    return this;
  }

  single(): QueryBuilder<any> {
    this.descriptor.singleMode = 'single';
    return this as unknown as QueryBuilder<any>;
  }

  maybeSingle(): QueryBuilder<any> {
    this.descriptor.singleMode = 'maybeSingle';
    return this as unknown as QueryBuilder<any>;
  }

  then<TResult1 = DbResult<T>, TResult2 = never>(
    onfulfilled?: ((value: DbResult<T>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.runner(this.descriptor).then(onfulfilled, onrejected);
  }
}

export class DbClient {
  private runner: QueryRunner;

  constructor(runner: QueryRunner) {
    this.runner = runner;
  }

  from<T = any>(table: string): QueryBuilder<T> {
    return new QueryBuilder<T>(table, this.runner);
  }

  rpc<T = any>(
    name: string,
    args?: Record<string, unknown>
  ): Promise<DbResult<T>> {
    return this.runner({
      kind: 'rpc',
      rpcName: name,
      rpcArgs: args ?? {},
    });
  }
}
