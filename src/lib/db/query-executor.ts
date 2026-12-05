import { randomUUID } from 'crypto';
import type { Db, Filter, Document } from 'mongodb';
import { getDb, stripMongoIds } from '@/lib/mongodb';
import type { DbResult, QueryDescriptor, QueryFilter } from './types';

const ALLOWED_TABLES = new Set([
  'profiles',
  'users',
  'whatsapp_config',
  'contacts',
  'tags',
  'contact_tags',
  'custom_fields',
  'contact_custom_values',
  'contact_notes',
  'conversations',
  'messages',
  'message_reactions',
  'pipelines',
  'pipeline_stages',
  'deals',
  'message_templates',
  'broadcasts',
  'broadcast_recipients',
  'automations',
  'automation_steps',
  'automation_executions',
  'flows',
  'flow_nodes',
  'flow_edges',
  'flow_runs',
  'flow_run_events',
  'flow_sessions',
]);

const DIRECT_USER_ID_TABLES = new Set([
  'whatsapp_config',
  'contacts',
  'tags',
  'custom_fields',
  'conversations',
  'pipelines',
  'deals',
  'message_templates',
  'broadcasts',
  'automations',
  'flows',
  'flow_runs',
  'flow_sessions',
]);

function resolveCollectionName(table: string): string {
  return table === 'profiles' ? 'users' : table;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function ilikeToRegex(pattern: string): RegExp {
  const escaped = pattern
    .split('%')
    .map((part) => part.split('_').map(escapeRegex).join('.'))
    .join('.*');
  return new RegExp(`^${escaped}$`, 'i');
}

function parseOrExpression(expr: string): Filter<Document>[] {
  // Supports PostgREST-style `col.op.val,col2.op.val2`
  const clauses: Filter<Document>[] = [];
  for (const part of expr.split(',')) {
    const trimmed = part.trim();
    const firstDot = trimmed.indexOf('.');
    const secondDot = firstDot >= 0 ? trimmed.indexOf('.', firstDot + 1) : -1;
    if (firstDot < 0 || secondDot < 0) continue;
    const col = trimmed.slice(0, firstDot);
    const op = trimmed.slice(firstDot + 1, secondDot);
    const val = trimmed.slice(secondDot + 1);
    if (op === 'ilike') {
      clauses.push({ [col]: { $regex: ilikeToRegex(val) } });
    } else if (op === 'eq') {
      clauses.push({ [col]: val });
    } else if (op === 'neq') {
      clauses.push({ [col]: { $ne: val } });
    } else if (op === 'is' && val === 'null') {
      clauses.push({ [col]: null });
    }
  }
  return clauses;
}

function buildMongoFilter(filters: QueryFilter[] = []): Filter<Document> {
  const andConditions: Filter<Document>[] = [];

  for (const f of filters) {
    const col = f.column ?? '';
    switch (f.op) {
      case 'eq':
        andConditions.push({ [col]: f.value });
        break;
      case 'neq':
        andConditions.push({ [col]: { $ne: f.value } });
        break;
      case 'gt':
        andConditions.push({ [col]: { $gt: f.value } });
        break;
      case 'gte':
        andConditions.push({ [col]: { $gte: f.value } });
        break;
      case 'lt':
        andConditions.push({ [col]: { $lt: f.value } });
        break;
      case 'lte':
        andConditions.push({ [col]: { $lte: f.value } });
        break;
      case 'in': {
        const arr = Array.isArray(f.value) ? f.value : [];
        andConditions.push({ [col]: { $in: arr } });
        break;
      }
      case 'is':
        andConditions.push({ [col]: f.value });
        break;
      case 'ilike':
        andConditions.push({ [col]: { $regex: ilikeToRegex(String(f.value ?? '')) } });
        break;
      case 'or': {
        const orClauses = parseOrExpression(String(f.value ?? ''));
        if (orClauses.length > 0) {
          andConditions.push({ $or: orClauses });
        }
        break;
      }
      case 'not':
        if (f.notOp === 'is' && f.value === null) {
          andConditions.push({ [col]: { $ne: null } });
        } else if (f.notOp === 'in' && Array.isArray(f.value)) {
          andConditions.push({ [col]: { $nin: f.value } });
        } else {
          andConditions.push({ [col]: { $ne: f.value } });
        }
        break;
    }
  }

  if (andConditions.length === 0) return {};
  if (andConditions.length === 1) return andConditions[0];
  return { $and: andConditions };
}

async function getScopeFilter(
  db: Db,
  table: string,
  userId: string | null
): Promise<Filter<Document> | null> {
  if (!userId) return {};

  if (table === 'profiles' || table === 'users') {
    return { id: userId };
  }

  if (DIRECT_USER_ID_TABLES.has(table)) {
    return { user_id: userId };
  }

  if (
    table === 'contact_tags' ||
    table === 'contact_custom_values' ||
    table === 'contact_notes'
  ) {
    const owned = await db
      .collection('contacts')
      .find({ user_id: userId }, { projection: { id: 1 } })
      .toArray();
    return { contact_id: { $in: owned.map((d) => d.id) } };
  }

  if (table === 'messages' || table === 'message_reactions') {
    const owned = await db
      .collection('conversations')
      .find({ user_id: userId }, { projection: { id: 1 } })
      .toArray();
    return { conversation_id: { $in: owned.map((d) => d.id) } };
  }

  if (table === 'pipeline_stages') {
    const owned = await db
      .collection('pipelines')
      .find({ user_id: userId }, { projection: { id: 1 } })
      .toArray();
    return { pipeline_id: { $in: owned.map((d) => d.id) } };
  }

  if (table === 'broadcast_recipients') {
    const owned = await db
      .collection('broadcasts')
      .find({ user_id: userId }, { projection: { id: 1 } })
      .toArray();
    return { broadcast_id: { $in: owned.map((d) => d.id) } };
  }

  if (table === 'automation_steps' || table === 'automation_executions') {
    const owned = await db
      .collection('automations')
      .find({ user_id: userId }, { projection: { id: 1 } })
      .toArray();
    return { automation_id: { $in: owned.map((d) => d.id) } };
  }

  if (table === 'flow_nodes' || table === 'flow_edges') {
    const owned = await db
      .collection('flows')
      .find({ user_id: userId }, { projection: { id: 1 } })
      .toArray();
    return { flow_id: { $in: owned.map((d) => d.id) } };
  }

  if (table === 'flow_run_events') {
    const owned = await db
      .collection('flow_runs')
      .find({ user_id: userId }, { projection: { id: 1 } })
      .toArray();
    return { flow_run_id: { $in: owned.map((d) => d.id) } };
  }

  return null;
}

function sanitizeProfileDoc(doc: Document): Document {
  const rest = { ...doc };
  delete rest.password_hash;
  delete rest.token_version;
  delete rest._id;
  return {
    ...rest,
    user_id: rest.id,
  };
}

async function applyJoins(
  db: Db,
  table: string,
  selectStr: string | undefined,
  rows: Document[]
): Promise<Document[]> {
  if (!selectStr || rows.length === 0) return rows;

  let enriched = rows;

  if (selectStr.includes('contact:contacts(')) {
    const contactIds = [...new Set(rows.map((r) => r.contact_id).filter(Boolean))];
    const contacts = contactIds.length
      ? stripMongoIds(
          await db.collection('contacts').find({ id: { $in: contactIds } }).toArray()
        )
      : [];
    const map = new Map(contacts.map((c) => [c.id, c]));
    enriched = enriched.map((r) => ({
      ...r,
      contact: r.contact_id ? map.get(r.contact_id) ?? null : null,
    }));
  }

  if (selectStr.includes('stage:pipeline_stages(')) {
    const stageIds = [...new Set(rows.map((r) => r.stage_id).filter(Boolean))];
    const stages = stageIds.length
      ? stripMongoIds(
          await db.collection('pipeline_stages').find({ id: { $in: stageIds } }).toArray()
        )
      : [];
    const map = new Map(stages.map((s) => [s.id, s]));
    enriched = enriched.map((r) => ({
      ...r,
      stage: r.stage_id ? map.get(r.stage_id) ?? null : null,
    }));
  }

  if (table === 'contact_tags' && selectStr.includes('tags(')) {
    const tagIds = [...new Set(rows.map((r) => r.tag_id).filter(Boolean))];
    const tags = tagIds.length
      ? stripMongoIds(
          await db.collection('tags').find({ id: { $in: tagIds } }).toArray()
        )
      : [];
    const map = new Map(tags.map((t) => [t.id, t]));
    enriched = enriched.map((r) => ({
      ...r,
      tags: r.tag_id ? map.get(r.tag_id) ?? null : null,
    }));
  }

  if (selectStr.includes('assignee:profiles')) {
    const userIds = [...new Set(rows.map((r) => r.assigned_to).filter(Boolean))];
    const users = userIds.length
      ? (await db.collection('users').find({ id: { $in: userIds } }).toArray()).map(
          sanitizeProfileDoc
        )
      : [];
    const map = new Map(users.map((u) => [u.id, u]));
    enriched = enriched.map((r) => ({
      ...r,
      assignee: r.assigned_to ? map.get(r.assigned_to) ?? null : null,
    }));
  }

  if (table === 'broadcast_recipients' && selectStr.includes('broadcasts!inner(')) {
    const broadcastIds = [...new Set(rows.map((r) => r.broadcast_id).filter(Boolean))];
    const broadcasts = broadcastIds.length
      ? stripMongoIds(
          await db.collection('broadcasts').find({ id: { $in: broadcastIds } }).toArray()
        )
      : [];
    const map = new Map(broadcasts.map((b) => [b.id, b]));
    enriched = enriched
      .filter((r) => r.broadcast_id && map.has(r.broadcast_id))
      .map((r) => ({
        ...r,
        broadcasts: map.get(r.broadcast_id),
      }));
  }

  return enriched;
}

function mergeFilters(a: Filter<Document>, b: Filter<Document>): Filter<Document> {
  const aEmpty = Object.keys(a).length === 0;
  const bEmpty = Object.keys(b).length === 0;
  if (aEmpty && bEmpty) return {};
  if (aEmpty) return b;
  if (bEmpty) return a;
  return { $and: [a, b] };
}

export async function executeQuery(
  descriptor: QueryDescriptor,
  userId: string | null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<DbResult<any>> {
  try {
    const db = await getDb();

    if (descriptor.kind === 'rpc') {
      const name = descriptor.rpcName;
      const args = descriptor.rpcArgs ?? {};
      if (name === 'increment_automation_execution_count') {
        await db
          .collection('automations')
          .updateOne({ id: args.automation_uuid }, { $inc: { execution_count: 1 } });
        return { data: null, error: null };
      }
      if (name === 'increment_flow_execution_count') {
        await db
          .collection('flows')
          .updateOne({ id: args.flow_uuid }, { $inc: { execution_count: 1 } });
        return { data: null, error: null };
      }
      return { data: null, error: { message: `Unknown RPC: ${name}` } };
    }

    const table = descriptor.table ?? '';
    if (!ALLOWED_TABLES.has(table)) {
      return { data: null, error: { message: `Table not allowed: ${table}` } };
    }

    const scopeFilter = await getScopeFilter(db, table, userId);
    if (scopeFilter === null) {
      return { data: null, error: { message: `Forbidden table: ${table}` } };
    }

    const colName = resolveCollectionName(table);
    const col = db.collection(colName);
    const userFilter = buildMongoFilter(descriptor.filters);
    const finalFilter = mergeFilters(scopeFilter, userFilter);
    const op = descriptor.operation ?? 'select';

    if (op === 'select') {
      if (descriptor.head && descriptor.count) {
        const count = await col.countDocuments(finalFilter);
        return { data: null, error: null, count };
      }

      let cursor = col.find(finalFilter);
      if (descriptor.orders && descriptor.orders.length > 0) {
        const sortObj: Record<string, 1 | -1> = {};
        for (const o of descriptor.orders) {
          sortObj[o.column] = o.ascending ? 1 : -1;
        }
        cursor = cursor.sort(sortObj);
      }

      if (
        typeof descriptor.rangeFrom === 'number' &&
        typeof descriptor.rangeTo === 'number'
      ) {
        cursor = cursor
          .skip(descriptor.rangeFrom)
          .limit(descriptor.rangeTo - descriptor.rangeFrom + 1);
      } else if (typeof descriptor.limitCount === 'number') {
        cursor = cursor.limit(descriptor.limitCount);
      }

      const rawDocs = await cursor.toArray();
      let rows =
        colName === 'users'
          ? rawDocs.map(sanitizeProfileDoc)
          : stripMongoIds(rawDocs);

      rows = await applyJoins(db, table, descriptor.select, rows);

      const count =
        descriptor.count === 'exact'
          ? await col.countDocuments(finalFilter)
          : undefined;

      if (descriptor.singleMode === 'single') {
        if (rows.length === 0) {
          return {
            data: null,
            error: { message: 'Row not found', code: 'PGRST116' },
            count: count ?? null,
          };
        }
        return { data: rows[0], error: null, count: count ?? null };
      }

      if (descriptor.singleMode === 'maybeSingle') {
        return { data: rows[0] ?? null, error: null, count: count ?? null };
      }

      return { data: rows, error: null, count: count ?? null };
    }

    if (op === 'insert') {
      const now = new Date().toISOString();
      const inputItems = Array.isArray(descriptor.payload)
        ? descriptor.payload
        : [descriptor.payload as Record<string, unknown>];

      const docs = inputItems.map((item) => {
        const doc: Document = {
          ...item,
          id: (item.id as string) || randomUUID(),
          created_at: (item.created_at as string) || now,
        };
        if (userId && DIRECT_USER_ID_TABLES.has(table) && !doc.user_id) {
          doc.user_id = userId;
        }
        if (doc.updated_at === undefined) {
          doc.updated_at = now;
        }
        return doc;
      });

      await col.insertMany(docs);
      const clean = stripMongoIds(docs);
      if (descriptor.singleMode === 'single' || descriptor.singleMode === 'maybeSingle') {
        return { data: clean[0] ?? null, error: null };
      }
      return { data: descriptor.select ? clean : null, error: null };
    }

    if (op === 'update') {
      const updates = {
        ...(descriptor.payload as Record<string, unknown>),
        updated_at: new Date().toISOString(),
      };
      if (descriptor.select) {
        const matched = await col.find(finalFilter).toArray();
        if (matched.length > 0) {
          await col.updateMany(finalFilter, { $set: updates });
        }
        const updatedDocs = await col
          .find({ id: { $in: matched.map((m) => m.id) } })
          .toArray();
        const clean =
          colName === 'users'
            ? updatedDocs.map(sanitizeProfileDoc)
            : stripMongoIds(updatedDocs);
        if (descriptor.singleMode === 'single' || descriptor.singleMode === 'maybeSingle') {
          return { data: clean[0] ?? null, error: null };
        }
        return { data: clean, error: null };
      }
      await col.updateMany(finalFilter, { $set: updates });
      return { data: null, error: null };
    }

    if (op === 'upsert') {
      const now = new Date().toISOString();
      const inputItems = Array.isArray(descriptor.payload)
        ? descriptor.payload
        : [descriptor.payload as Record<string, unknown>];
      const conflictCols = (descriptor.onConflict ?? 'id')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const results: Document[] = [];
      for (const item of inputItems) {
        const matchFilter: Filter<Document> = {};
        for (const c of conflictCols) {
          if (item[c] !== undefined) {
            matchFilter[c] = item[c];
          }
        }
        if (userId && DIRECT_USER_ID_TABLES.has(table) && !matchFilter.user_id) {
          matchFilter.user_id = userId;
        }

        const existing =
          Object.keys(matchFilter).length > 0
            ? await col.findOne(matchFilter)
            : null;

        if (existing) {
          const updateFields = { ...item, updated_at: now };
          await col.updateOne({ id: existing.id }, { $set: updateFields });
          const updated = await col.findOne({ id: existing.id });
          if (updated) results.push(updated);
        } else {
          const doc: Document = {
            ...item,
            id: (item.id as string) || randomUUID(),
            created_at: (item.created_at as string) || now,
            updated_at: now,
          };
          if (userId && DIRECT_USER_ID_TABLES.has(table) && !doc.user_id) {
            doc.user_id = userId;
          }
          await col.insertOne(doc);
          results.push(doc);
        }
      }

      const clean = stripMongoIds(results);
      if (descriptor.singleMode === 'single' || descriptor.singleMode === 'maybeSingle') {
        return { data: clean[0] ?? null, error: null };
      }
      return { data: descriptor.select ? clean : null, error: null };
    }

    if (op === 'delete') {
      if (descriptor.select) {
        const toDelete = await col.find(finalFilter).toArray();
        await col.deleteMany(finalFilter);
        const clean = stripMongoIds(toDelete);
        if (descriptor.singleMode === 'single' || descriptor.singleMode === 'maybeSingle') {
          return { data: clean[0] ?? null, error: null };
        }
        return { data: clean, error: null };
      }
      await col.deleteMany(finalFilter);
      return { data: null, error: null };
    }

    return { data: null, error: { message: `Unsupported operation: ${op}` } };
  } catch (err: unknown) {
    console.error('[db/query-executor] Error:', err);
    const e = err as { message?: string; code?: unknown };
    return {
      data: null,
      error: {
        message: e?.message ?? 'Database query failed',
        code: e?.code ? String(e.code) : undefined,
      },
    };
  }
}
