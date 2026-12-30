// Server-only startup gate. No admin credentials, order data, or schema mutations.
import {pathToFileURL} from 'node:url'
import {serverPool} from './pool.mjs'
import {verifyTransport} from '../scripts/check-neon.mjs'

const check = `
  SELECT current_database() = 'slipsignal' AS target,
    session_user = current_user AND r.rolcanlogin AND NOT (
      r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls
      OR pg_has_role(r.oid, d.datdba, 'MEMBER')
      OR pg_has_role(r.oid, s.nspowner, 'MEMBER')
    ) AS limited,
    pg_has_role(r.oid, 'slipsignal_runtime', 'USAGE') AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles other
      WHERE other.rolname NOT IN (current_user, 'slipsignal_runtime')
        AND pg_has_role(r.oid, other.oid, 'MEMBER')
    ) AS dedicated,
    has_schema_privilege(r.oid, s.oid, 'USAGE')
      AND NOT has_schema_privilege(r.oid, s.oid, 'CREATE')
      AND NOT has_database_privilege(r.oid, d.oid, 'CREATE') AS access
  FROM pg_catalog.pg_roles r, pg_catalog.pg_database d, pg_catalog.pg_namespace s
  WHERE r.rolname = current_user AND d.datname = current_database() AND s.nspname = 'slipsignal'
`

export async function verifyRuntime(client) {
  verifyTransport(client)
  const {rows} = await client.query(check)
  if (rows.length !== 1 || !['target','limited','dedicated','access'].every(k=>rows[0]?.[k]===true))
    throw new Error('Expected a dedicated, restricted SlipSignal database login.')
}

// Validate the effective login on a real connection before returning the application pool.
export async function openServerPool(url=process.env.DATABASE_URL) {
  const pool=serverPool(url)
  try {
    const client=await pool.connect()
    try { await verifyRuntime(client) } finally { client.release() }
    return pool
  } catch {
    await pool.end()
    throw new Error('Runtime verification failed. Check endpoint, TLS and role grants.')
  }
}

async function run() {
  try {
    const pool=await openServerPool()
    await pool.end()
    console.log('SlipSignal runtime database login verified. Staff sign-in and table access not checked.')
    return 0
  } catch {
    console.error('No verified runtime login. Check server secrets and role privileges.')
    return 1
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) process.exitCode=await run()
