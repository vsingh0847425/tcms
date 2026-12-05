-- Run with psql as a cluster administrator on a NEW deployment cluster.
-- Existing roles/databases cause a stop rather than changing their credentials.
\set ON_ERROR_STOP on
CREATE ROLE tcms_owner LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
CREATE ROLE tcms_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
\password tcms_owner
\password tcms_app
CREATE DATABASE tcms OWNER tcms_owner;
REVOKE ALL ON DATABASE tcms FROM PUBLIC;
GRANT CONNECT ON DATABASE tcms TO tcms_owner, tcms_app;
