#!/usr/bin/env bash
# Moves .env into NordPass (item flowplan-poc-local-env, folder env-secrets),
# adds the Google OAuth client from its downloaded JSON, writes .env.refs and
# removes .env. Values go through /dev/fd pipes, never argv, disk or stdout.
#
#   ./np-migrate.sh ~/Downloads/client_secret_….json
set -euo pipefail
cd "$(dirname "$0")"
ITEM=flowplan-poc-local-env
HELPER="$HOME/.claude-personal/skills/kuro-nordpass-cli/scripts/np-note-to-fields.mjs"
JSON="${1:?usage: ./np-migrate.sh <client_secret_….json>}"

[ -f "$JSON" ] || { echo "Not found: $JSON"; exit 1; }
jq -e '.web.client_id and .web.client_secret' "$JSON" >/dev/null \
  || { echo "Not a Web application client JSON: $JSON"; exit 1; }

# Prints the id of the one item named $ITEM, nothing if none; fails if several.
item_id() {
  np item list --format json | jq -r --arg t "$ITEM" \
    '[.[] | select(.title==$t)] | if length<=1 then (.[0].id // empty) else error("several items named \($t): keep one, delete the rest") end'
}

if [ -f .env.refs ]; then
  # Already migrated: reuse the item the refs point at.
  ID=$(sed -nE '1s#^[^=]+=item:([^/]+)/.*#\1#p' .env.refs)
  [ -n "$ID" ] || { echo "Cannot read the item id from .env.refs"; exit 1; }
else
  ID=$(item_id)
  if [ -z "$ID" ]; then
    [ -f .env ] || { echo ".env not found and no NordPass item $ITEM"; exit 1; }
    np item create --type note --name "$ITEM" --folder env-secrets --note @.env >/dev/null
    ID=$(item_id)
  fi
  node "$HELPER" "$ID" .env.refs
fi

np item edit "$ID" \
  --hidden-field "OIDC_CLIENT_ID=@"<(jq -j '.web.client_id' "$JSON") \
  --hidden-field "OIDC_CLIENT_SECRET=@"<(jq -j '.web.client_secret' "$JSON") >/dev/null

for k in OIDC_CLIENT_ID OIDC_CLIENT_SECRET; do
  grep -q "^$k=" .env.refs || printf '%s=item:%s/custom:%s\n' "$k" "$ID" "$k" >> .env.refs
done

np run --env-file .env.refs -- env -u PKG_EXECPATH bash -c '
  for k in RDS_MASTER_PASSWORD FLOWPLAN_DB_PASSWORD S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY FLOWPLAN_ENCRYPTION_KEY OIDC_CLIENT_ID OIDC_CLIENT_SECRET; do
    if [ -n "$(printenv "$k")" ]; then echo "$k set"; else echo "$k missing"; exit 1; fi
  done
  if [[ -f .env ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
      [[ -z "$line" || "$line" == \#* ]] && continue
      key=${line%%=*}
      if [[ ! "$key" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ || "$line" != *=* || ${!key-} != "${line#*=}" || -z ${!key+x} ]] || ! grep -q "^${key}=item:" .env.refs; then
        echo "Local .env differs from the migrated fields; keeping .env." >&2
        exit 1
      fi
    done < .env
  fi'

rm -f .env
echo "Done: NordPass item $ID, refs in .env.refs, plaintext .env removed."
echo "The JSON still holds the secret: rm '$JSON' once SSO works."
