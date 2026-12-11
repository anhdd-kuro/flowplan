#!/bin/sh
# Starts the POC with secrets from NordPass (.env.refs), falling back to .env.
set -eu
cd "$(dirname "$0")"
if [ -f .env.refs ]; then
  exec np run --env-file .env.refs -- env -u PKG_EXECPATH docker compose up -d "$@"
fi
[ -f .env ] || { echo "No .env.refs or .env: run ./setup-env.sh or ./np-migrate.sh"; exit 1; }
exec docker compose up -d "$@"
