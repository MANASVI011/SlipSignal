// SlipSignal: check a server connection without touching order tables or printing secrets.
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

function reject() {
  throw new Error('Set a private server-side DATABASE_URL for a Neon PostgreSQL endpoint with TLS.')
}

export function neonSettings(raw) {
  if (!raw || raw !== raw.trim() || /[\r\n]/.test(raw)) reject()
  let u
  try { u = new URL(raw) } catch { reject() }
  const opts = new Set(['sslmode', 'channel_binding'])
  if (!['postgres:', 'postgresql:'].includes(u.protocol) ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech$/i.test(u.hostname) ||
      !u.username || !u.password || !/^\/[^/]+$/.test(u.pathname) ||
      (u.port && u.port !== '5432') || u.hash ||
      [...u.searchParams.keys()].some(k=>!opts.has(k) || u.searchParams.getAll(k).length!==1) ||
      !['require','verify-full'].includes(u.searchParams.get('sslmode')) ||
      (u.searchParams.has('channel_binding') && u.searchParams.get('channel_binding')!=='require')) reject()
  let user, password, database
  try {
    user=decodeURIComponent(u.username)
    password=decodeURIComponent(u.password)
    database=decodeURIComponent(u.pathname.slice(1))
  } catch { reject() }
  if ([user,password,database].some(s=>/[\u0000-\u001F\u007F]/.test(s)) || database.includes('/')) reject()
  // Explicit fields: do not let URL parameters replace the TLS settings.
  return {
    host:u.hostname, port:5432, user, password, database,
    ssl:{rejectUnauthorized:true}, enableChannelBinding:true,
    application_name:'slipsignal-check', connectionTimeoutMillis:12000,
    statement_timeout:6000, query_timeout:8000
  }
}

// A provider may terminate TLS at a proxy. Verify this client's own socket,
// not an unrelated connection between a proxy and a Postgres process.
export function verifyTransport(client) {
  const stream=client.connection?.stream
  if (stream?.encrypted !== true || stream.authorized !== true)
    throw new Error('Read-only TLS verification failed.')
}

export async function checkConnection(client) {
  try {
    await client.connect()
    verifyTransport(client)
    await client.query('BEGIN READ ONLY')
    const r = await client.query(
      "SELECT 1 AS ok, current_setting('transaction_read_only') AS ro"
    )
    const x=r.rows[0]
    if (r.rows.length!==1 || x?.ok!==1 || x.ro!=='on')
      throw new Error('Read-only TLS verification failed.')
    await client.query('ROLLBACK')
    return 'PostgreSQL reachable over TLS · read-only query passed. No app data read or modified.'
  } finally {await client.end()}
}

async function main() {
  let settings
  try { settings = neonSettings(process.env.DATABASE_URL) }
  catch { console.error('Missing or invalid Neon DATABASE_URL. Use a server secret, never a client variable.'); return 2 }
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0') {
    console.error('Re-enable certificate checks and retry.');return 2
  }
  try {
    const {Client}=createRequire(new URL('../database/package.json',import.meta.url))('pg')
    console.log(await checkConnection(new Client(settings)))
    return 0
  } catch (e) {
    const reason=({MODULE_NOT_FOUND:'Install the locked database dependencies first.',
      '28P01':'Verify the database role and password in your secret manager.',
      '3D000':'Check the selected database in Neon.',
      'ENOTFOUND':'Check endpoint selection and network access.',
      'ETIMEDOUT':'Connection timed out. Check access and retry.'})[e?.code]
    console.error(reason || 'Connection not verified. Check the endpoint, role, network and TLS. No connection details printed.')
    return 1
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) process.exitCode=await main()
