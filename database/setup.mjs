// Database bootstrap only. Never import this administrative entry point from the web server.
import {pathToFileURL} from 'node:url'
import {neonSettings,verifyTransport} from '../scripts/check-neon.mjs'

const target = 'slipsignal'
const inspect = "SELECT pg_get_userbyid(datdba) = current_user AS owned, datallowconn AS available " +
  "FROM pg_catalog.pg_database WHERE datname = $1"
const stop = () => { throw new Error('Database setup precondition failed.') }

// The hostname confirmation is separate so the operator must select the intended branch.
// Credentials are never accepted as command arguments.
export function setupSettings(raw, expectedHost, mode = '--create') {
  if (mode !== '--verify' && mode !== '--create') stop()
  const settings = neonSettings(raw)
  if (settings.host !== expectedHost || !settings.host.startsWith('ep-') ||
      settings.host.split('.')[0].endsWith('-pooler') ||
      !(settings.database === 'neondb' || (mode === '--verify' && settings.database === target))) stop()
  return {...settings, application_name: 'slipsignal-init', statement_timeout:30000, query_timeout:35000}
}

export async function ensureDatabase(admin) {
  try {
    await admin.connect()
    verifyTransport(admin)
    const result = await admin.query(
      "SELECT current_database() AS db, current_setting('transaction_read_only') AS ro"
    )
    const session = result.rows[0]
    if (session?.db !== 'neondb' || session.ro !== 'off') stop()
    const state = async () => {
      const {rows} = await admin.query(inspect, [target])
      if (rows.length===0) return false
      if (rows.length!==1 || rows[0].owned!==true || rows[0].available!==true) stop()
      return true
    }
    if (await state()) return 'existing'
    // Fixed name, no SQL input from callers. PostgreSQL forbids CREATE DATABASE in a transaction.
    try { await admin.query('CREATE DATABASE slipsignal') }
    catch (err) {
      if (err?.code !== '42P04') throw err
      if (!await state()) stop()
      return 'existing'
    }
    if (!await state()) stop()
    return 'created'
  } finally { await admin.end() }
}

// A transaction-local table exercises a write without reading any customer's records.
// The connection also closes on errors, and no business schema is installed here.
export async function roundTrip(client) {
  try {
    await client.connect()
    verifyTransport(client)
    await client.query('BEGIN')
    try {
      const {rows} = await client.query('SELECT current_database() AS db')
      if (rows[0]?.db !== target) stop()
      await client.query('CREATE TEMP TABLE slipsignal_probe (revision int PRIMARY KEY) ON COMMIT DROP')
      await client.query('INSERT INTO pg_temp.slipsignal_probe VALUES ($1)', [1])
      const r=await client.query('UPDATE pg_temp.slipsignal_probe SET revision=2 WHERE revision=1 RETURNING revision')
      if (r.rowCount!==1 || r.rows[0]?.revision!==2) stop()
    } finally { await client.query('ROLLBACK') }
  } finally { await client.end() }
}

async function run() {
  const args=process.argv.slice(2)
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED==='0' ||
      args.length!==2 || !['--create','--verify'].includes(args[0])) {
    console.error('Use --create or --verify and a direct endpoint hostname. TLS verification is mandatory.')
    return 2
  }
  let config
  try { config=setupSettings(process.env.NEON_SETUP_URL,args[1],args[0]) }
  catch {
    console.error('Confirm the direct Neon endpoint. Use neondb for creation, neondb or slipsignal for verification.')
    return 2
  }
  try {
    const {Client}=await import('pg')
    if (args[0]==='--create') {
      const result=await ensureDatabase(new Client(config))
      console.log(result==='created' ? 'Created database slipsignal.' : 'Database slipsignal already exists under this owner. Nothing overwritten.')
    }
    await roundTrip(new Client({...config,database:target}))
    console.log('slipsignal: temporary write, read and rollback passed. App schema and staff sign-in not tested.')
    return 0
  } catch {
    console.error('Setup not verified. Check the selected branch, role, database ownership and TLS. No data was dropped. If creation succeeded, repeat with --verify.')
    return 1
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) process.exitCode=await run()
