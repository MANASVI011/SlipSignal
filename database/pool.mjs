// Server-side only. Staff authorization is a separate application check.
import {Pool} from 'pg'
import {neonSettings,verifyTransport} from '../scripts/check-neon.mjs'

const check = `
  SELECT pg_catalog.current_database() = 'slipsignal' AS target,
    session_user = current_user AND r.oid <> g.oid AND r.rolcanlogin AND NOT (
      r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls
      OR pg_catalog.pg_has_role(r.oid, d.datdba, 'MEMBER')
      OR pg_catalog.pg_has_role(r.oid, s.nspowner, 'MEMBER')
    ) AS limited,
    pg_catalog.pg_has_role(r.oid, g.oid, 'USAGE') AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles other
      WHERE other.rolname NOT IN (current_user, 'slipsignal_runtime')
        AND pg_catalog.pg_has_role(r.oid, other.oid, 'MEMBER')
    ) AS dedicated,
    NOT (g.rolcanlogin OR g.rolsuper OR g.rolcreatedb OR g.rolcreaterole
      OR g.rolreplication OR g.rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_catalog.pg_auth_members WHERE member = g.oid)
      AS group_ok,
    NOT EXISTS (
      SELECT 1 FROM pg_catalog.aclexplode(coalesce(s.nspacl, pg_catalog.acldefault('n', s.nspowner))) AS acl
      WHERE acl.grantee = 0
    ) AS private_schema,
    pg_catalog.has_schema_privilege(r.oid, s.oid, 'USAGE')
      AND NOT pg_catalog.has_schema_privilege(r.oid, s.oid, 'CREATE')
      AND NOT pg_catalog.has_database_privilege(r.oid, d.oid, 'CREATE')
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_namespace other_schema
        WHERE other_schema.nspname !~ '^pg_(temp|toast_temp)_[0-9]+$'
          AND pg_catalog.has_schema_privilege(r.oid, other_schema.oid, 'CREATE')
      ) AS access
  FROM pg_catalog.pg_roles r
    CROSS JOIN pg_catalog.pg_database d
    CROSS JOIN pg_catalog.pg_namespace s
    CROSS JOIN pg_catalog.pg_roles g
  WHERE g.rolname = 'slipsignal_runtime' AND r.rolname = current_user
    AND d.datname = pg_catalog.current_database() AND s.nspname = 'slipsignal'
`

export async function verifyRuntime(client) {
  verifyTransport(client)
  const {rows} = await client.query(check)
  const flags = ['target', 'limited', 'dedicated', 'access', 'group_ok', 'private_schema']
  if (rows.length !== 1 || !flags.every(key => rows[0]?.[key] === true))
    throw new Error('Expected a dedicated, restricted SlipSignal database login.')
}

export function serverPool(url = process.env.DATABASE_URL) {
  const cfg = neonSettings(url)
  if (cfg.database !== 'slipsignal' || process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    throw new Error('A verified app connection to slipsignal is required.')
  // pg waits for onConnect before offering a new physical connection to a caller.
  // This also covers a replacement for a closed/idle client, not just startup.
  return new Pool({
    ...cfg, application_name:'slipsignal-server', max:4, idleTimeoutMillis:15000,
    onConnect: verifyRuntime,
  })
}
