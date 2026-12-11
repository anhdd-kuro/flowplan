-- Run once as the RDS master user (rds_superuser), e.g.:
--   psql "host=<rds-endpoint> user=postgres dbname=postgres sslmode=require" \
--     -v password='<flowplan-db-password>' -f rds-init.sql
-- Locally, initdb.sh runs it inside the "rds" container.
--
-- Flowplan connects as its own role `flowplan`: owner of the database
-- `flowplan`, no superuser rights (same model as deploy/compose/cluster).
\set ON_ERROR_STOP on
CREATE ROLE flowplan LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'password';
-- RDS (PostgreSQL 16+): the master user must be a member to create a
-- database owned by `flowplan`. Harmless on a plain superuser.
GRANT flowplan TO CURRENT_USER;
CREATE DATABASE flowplan OWNER flowplan;
\connect flowplan
-- Extensions in their own schema (lib/pg-extensions.ts). Both are on the
-- RDS allow list: pg_trgm always, vector (pgvector) when available.
CREATE SCHEMA IF NOT EXISTS flowplan_ext AUTHORIZATION flowplan;
CREATE EXTENSION IF NOT EXISTS pg_trgm SCHEMA flowplan_ext;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
    CREATE EXTENSION IF NOT EXISTS vector SCHEMA flowplan_ext;
  END IF;
END $$;
