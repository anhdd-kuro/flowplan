#!/bin/sh
# Local stand-in for the one-time RDS setup: run rds-init.sql as the master user.
set -eu
psql --username "$POSTGRES_USER" --dbname postgres -v password="$FLOWPLAN_DB_PASSWORD" -f /rds-init.sql
