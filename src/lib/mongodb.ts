import { MongoClient, type Db, type Collection, type Document } from 'mongodb';

const globalForMongo = globalThis as unknown as {
  _mongoClientPromise?: Promise<MongoClient>;
  _mongoIndexesPromise?: Promise<void>;
};

function getMongoUri(): string {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not set in environment variables');
  }
  return uri;
}

function getClientPromise(): Promise<MongoClient> {
  if (!globalForMongo._mongoClientPromise) {
    const client = new MongoClient(getMongoUri(), {
      maxPoolSize: 10,
    });
    globalForMongo._mongoClientPromise = client.connect();
  }
  return globalForMongo._mongoClientPromise;
}

async function ensureIndexes(db: Db): Promise<void> {
  if (!globalForMongo._mongoIndexesPromise) {
    globalForMongo._mongoIndexesPromise = (async () => {
      await Promise.all([
        db.collection('users').createIndex({ email: 1 }, { unique: true }),
        db.collection('users').createIndex({ id: 1 }, { unique: true }),
        db.collection('whatsapp_config').createIndex({ user_id: 1 }, { unique: true }),
        db.collection('contacts').createIndex({ user_id: 1, phone: 1 }, { unique: true }),
        db.collection('contacts').createIndex({ id: 1 }, { unique: true }),
        db.collection('tags').createIndex({ user_id: 1, name: 1 }),
        db.collection('contact_tags').createIndex({ contact_id: 1, tag_id: 1 }, { unique: true }),
        db.collection('conversations').createIndex({ user_id: 1, contact_id: 1 }, { unique: true }),
        db.collection('conversations').createIndex({ user_id: 1, last_message_at: -1 }),
        db.collection('messages').createIndex({ conversation_id: 1, created_at: 1 }),
        db.collection('messages').createIndex({ message_id: 1 }, { sparse: true }),
        db.collection('message_reactions').createIndex({ conversation_id: 1, message_id: 1 }),
        db.collection('pipelines').createIndex({ user_id: 1 }),
        db.collection('pipeline_stages').createIndex({ pipeline_id: 1, position: 1 }),
        db.collection('deals').createIndex({ user_id: 1, stage_id: 1 }),
        db.collection('message_templates').createIndex({ user_id: 1, name: 1 }),
        db.collection('broadcasts').createIndex({ user_id: 1, created_at: -1 }),
        db.collection('broadcast_recipients').createIndex({ broadcast_id: 1 }),
        db.collection('automations').createIndex({ user_id: 1 }),
        db.collection('automation_executions').createIndex({ status: 1, next_run_at: 1 }),
        db.collection('flows').createIndex({ user_id: 1 }),
        db.collection('flow_runs').createIndex({ flow_id: 1, started_at: -1 }),
        db.collection('flow_sessions').createIndex({ conversation_id: 1, status: 1 }),
      ]).catch((err) => {
        console.error('[mongodb] Index creation warning:', err);
      });
    })();
  }
  await globalForMongo._mongoIndexesPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getClientPromise();
  const dbName = process.env.MONGODB_DB || undefined;
  const db = client.db(dbName);
  await ensureIndexes(db);
  return db;
}

export async function getCollection<T extends Document = Document>(
  name: string
): Promise<Collection<T>> {
  const db = await getDb();
  return db.collection<T>(name);
}

/**
 * Strip MongoDB's internal `_id` from a document or array of documents
 * so serialized responses match the app's TypeScript interfaces.
 */
export function stripMongoId<T extends Record<string, unknown>>(doc: T): Omit<T, '_id'>;
export function stripMongoId<T extends Record<string, unknown>>(
  doc: T | null
): Omit<T, '_id'> | null;
export function stripMongoId<T extends Record<string, unknown>>(
  doc: T | null
): Omit<T, '_id'> | null {
  if (!doc) return null;
  const rest = { ...doc };
  delete rest._id;
  return rest;
}

export function stripMongoIds<T extends Record<string, unknown>>(docs: T[]): Omit<T, '_id'>[] {
  return docs.map((d) => stripMongoId(d));
}
