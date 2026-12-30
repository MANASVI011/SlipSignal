-- Read-only: never expose names, passwords, order contents or connection URLs.
SELECT current_database() = 'slipsignal' AS correct_database,
  NOT r.rolcanlogin AND NOT r.rolsuper AND NOT r.rolcreatedb
    AND NOT r.rolcreaterole AND NOT r.rolreplication AND NOT r.rolbypassrls
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members WHERE member = r.oid)
    AS restricted_group,
  has_schema_privilege(r.oid, s.oid, 'USAGE') AS can_use_schema,
  NOT has_schema_privilege(r.oid, s.oid, 'CREATE')
    AND NOT has_database_privilege(r.oid, current_database(), 'CREATE') AS cannot_create,
  NOT EXISTS (
    SELECT 1 FROM aclexplode(coalesce(s.nspacl, acldefault('n', s.nspowner))) AS grants
    WHERE grants.grantee = 0
  ) AS schema_private
FROM pg_catalog.pg_roles AS r CROSS JOIN pg_catalog.pg_namespace AS s
WHERE r.rolname = 'slipsignal_runtime' AND s.nspname = 'slipsignal';
