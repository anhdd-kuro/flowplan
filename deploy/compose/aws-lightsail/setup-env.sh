#!/bin/sh
# Writes .env with random secrets next to compose.yaml. Never overwrites.
set -eu
cd "$(dirname "$0")"
[ -e .env ] && { echo ".env exists, keeping it"; exit 0; }
[ -e .env.refs ] && { echo ".env.refs exists, keeping migrated settings"; exit 0; }
umask 077
rand() { openssl rand -hex "$1"; }
cat > .env <<EOF
RDS_MASTER_PASSWORD=$(rand 24)
FLOWPLAN_DB_PASSWORD=$(rand 24)
S3_ACCESS_KEY_ID=poc$(rand 8)
S3_SECRET_ACCESS_KEY=$(rand 24)
S3_BUCKET=flowplan-poc
S3_REGION=ap-northeast-1
FLOWPLAN_ENCRYPTION_KEY=$(openssl rand -base64 32)
APP_URL=http://localhost:3000
EOF
echo "wrote .env"
