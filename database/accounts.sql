-- One-time, atomic installation by the owner, only on the prepared database.
-- No existing table/role is taken over. No passwords or shop records in source.
DO $setup$
BEGIN
  IF current_database() <> 'slipsignal' OR NOT EXISTS (
    SELECT 1 FROM pg_namespace WHERE nspname='slipsignal' AND nspowner=current_user::regrole
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname='slipsignal_runtime' AND NOT rolcanlogin AND NOT rolbypassrls
  ) THEN RAISE EXCEPTION 'Check database, owner and runtime group.'; END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname='slipsignal_web') THEN
    RAISE EXCEPTION 'Login exists. Do not run the installation twice.';
  END IF;
  CREATE TABLE slipsignal.accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shop text NOT NULL CHECK (length(shop) BETWEEN 1 AND 70),
    email text NOT NULL UNIQUE CHECK (email=lower(email) AND length(email)<=254),
    verifier text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE slipsignal.sessions (
    digest text PRIMARY KEY, owner_id uuid NOT NULL REFERENCES slipsignal.accounts(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
  );
  CREATE INDEX sessions_expiry ON slipsignal.sessions(expires_at);
  CREATE INDEX sessions_owner ON slipsignal.sessions(owner_id);
  CREATE TABLE slipsignal.desks (
    owner_id uuid PRIMARY KEY REFERENCES slipsignal.accounts(id) ON DELETE CASCADE,
    orders jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(orders)='array'),
    changed_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE slipsignal.desks ENABLE ROW LEVEL SECURITY;
  ALTER TABLE slipsignal.desks FORCE ROW LEVEL SECURITY;
  CREATE POLICY owner_desk ON slipsignal.desks TO slipsignal_runtime
    USING (owner_id=nullif(current_setting('slipsignal.shop_id',true),'')::uuid)
    WITH CHECK (owner_id=nullif(current_setting('slipsignal.shop_id',true),'')::uuid);
  CREATE TABLE slipsignal.throttle (
    bucket text PRIMARY KEY, attempts integer NOT NULL, until_at timestamptz NOT NULL
  );
  CREATE INDEX throttle_expiry ON slipsignal.throttle(until_at);
  REVOKE ALL ON slipsignal.accounts, slipsignal.sessions, slipsignal.desks, slipsignal.throttle FROM PUBLIC;
  GRANT SELECT, INSERT ON slipsignal.accounts TO slipsignal_runtime;
  GRANT SELECT, INSERT, DELETE ON slipsignal.sessions TO slipsignal_runtime;
  GRANT SELECT, INSERT, UPDATE ON slipsignal.desks TO slipsignal_runtime;
  GRANT SELECT, INSERT, UPDATE, DELETE ON slipsignal.throttle TO slipsignal_runtime;
  EXECUTE format('CREATE ROLE slipsignal_web WITH LOGIN INHERIT PASSWORD %L', gen_random_uuid()::text || gen_random_uuid()::text);
  GRANT slipsignal_runtime TO slipsignal_web;
  GRANT CONNECT ON DATABASE slipsignal TO slipsignal_web;
  IF has_schema_privilege('slipsignal_web','slipsignal','CREATE')
    OR has_database_privilege('slipsignal_web','slipsignal','CREATE')
    OR has_schema_privilege('slipsignal_web','public','CREATE')
    OR NOT has_schema_privilege('slipsignal_web','slipsignal','USAGE')
    OR NOT has_table_privilege('slipsignal_web','slipsignal.desks','UPDATE')
  THEN RAISE EXCEPTION 'Unexpected runtime permissions; installation rolled back.'; END IF;
END
$setup$;
