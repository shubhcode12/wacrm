// Create a never-expiring API key for /api/v1/messages.
// Usage (from the app folder): node scripts/create-api-key.mjs <user email> "<label>"
// The key is printed once; only its hash is stored. Revoke by deleting the api_keys row.
import { MongoClient } from 'mongodb'
import { createHash, randomBytes, randomUUID } from 'crypto'
import fs from 'fs'

const [email, name = 'api'] = process.argv.slice(2)
if (!email) { console.error('Usage: node scripts/create-api-key.mjs <user email> "<label>"'); process.exit(1) }
const env = { ...Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(l => l.includes('='))
  .map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^["']|["']$/g, '')])), ...process.env }
const client = await MongoClient.connect(env.MONGODB_URI)
const db = client.db(env.MONGODB_DB || undefined)
const user = await db.collection('users').findOne({ email: email.toLowerCase() })
if (!user) { console.error('No user with that email'); process.exit(1) }
const key = `wsp_${randomBytes(24).toString('hex')}`
await db.collection('api_keys').createIndex({ key_hash: 1 }, { unique: true })
await db.collection('api_keys').insertOne({
  id: randomUUID(), user_id: user.id, name, key_hash: createHash('sha256').update(key).digest('hex'),
  created_at: new Date().toISOString(), last_used_at: null,
})
console.log(key)
await client.close()
