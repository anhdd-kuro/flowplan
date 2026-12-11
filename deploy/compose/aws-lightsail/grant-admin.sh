#!/usr/bin/env bash
# Makes an SSO user an administrator. Google sends no "groups" claim, so the
# admin flag lives on a password-less local account row (password sign-in
# stays off with FLOWPLAN_LOCAL_LOGIN=false). Sign in with Google once
# before, and once again after, so the new session carries the admin group.
#
#   ./grant-admin.sh you@karabiner.tech
set -euo pipefail
cd "$(dirname "$0")"
EMAIL="${1:?usage: ./grant-admin.sh <email>}"
docker exec -i flowplan-aws-poc-rds-1 psql -v ON_ERROR_STOP=1 -U flowplan -d flowplan -v email="$EMAIL" <<'SQL'
\set QUIET on
SELECT count(*) = 1 AS found FROM users WHERE lower(email) = lower(:'email') AND disabled = 0 \gset
\if :found
INSERT INTO local_accounts(user_id, email, password_hash, is_admin, email_verified, verify_required, created_at)
SELECT id, email, '', 1, 1, 0, (extract(epoch FROM now()) * 1000)::bigint
FROM users WHERE lower(email) = lower(:'email') AND disabled = 0
ON CONFLICT (user_id) DO UPDATE SET is_admin = 1;
\echo Admin granted. Sign out and sign in with Google again.
\else
\echo No single active user with that e-mail: sign in with Google first.
\quit
\endif
SQL
