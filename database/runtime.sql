-- Run once as the database owner in a NEW, empty slipsignal project.
-- This reserves a private namespace and a permission group, not a login.
-- A collision aborts the entire statement instead of taking over an existing role.
DO $bootstrap$
BEGIN
  IF current_database() <> 'slipsignal' OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_database
    WHERE datname = current_database() AND datdba = current_user::regrole
  ) THEN
    RAISE EXCEPTION 'Select the dedicated slipsignal database as its owner';
  END IF;
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'slipsignal_runtime')
     OR to_regnamespace('slipsignal') IS NOT NULL THEN
    RAISE EXCEPTION 'Existing role or schema: inspect it instead of running bootstrap again';
  END IF;
  CREATE ROLE slipsignal_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
    NOREPLICATION NOBYPASSRLS;
  CREATE SCHEMA slipsignal AUTHORIZATION CURRENT_USER;
  REVOKE ALL ON SCHEMA slipsignal FROM PUBLIC;
  GRANT USAGE ON SCHEMA slipsignal TO slipsignal_runtime;
  IF NOT has_schema_privilege('slipsignal_runtime', 'slipsignal', 'USAGE')
     OR has_schema_privilege('slipsignal_runtime', 'slipsignal', 'CREATE')
     OR has_database_privilege('slipsignal_runtime', current_database(), 'CREATE') THEN
    RAISE EXCEPTION 'Incorrect runtime permissions';
  END IF;
END
$bootstrap$;
