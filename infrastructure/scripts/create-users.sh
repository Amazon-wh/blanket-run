#!/usr/bin/env bash
# Usage: USER_POOL_ID=... DEV_PASSWORD='...' ./create-users.sh
set -euo pipefail
: "${USER_POOL_ID:?}" "${DEV_PASSWORD:?}"
password_request_file="$(mktemp "${TMPDIR:-/tmp}/blanket-run-password.XXXXXX")"
chmod 600 "$password_request_file"
trap 'rm -f -- "$password_request_file"' EXIT

for pair in donor:DONOR centre:CENTRE_OPERATOR shelter:SHELTER_OPERATOR volunteer:VOLUNTEER admin:ADMIN; do
  email="${pair%%:*}@blanketrun.local"
  aws cognito-idp admin-create-user --user-pool-id "$USER_POOL_ID" --username "$email" \
    --user-attributes Name=email,Value="$email" Name=email_verified,Value=true --message-action SUPPRESS >/dev/null
  python3 - "$USER_POOL_ID" "$email" "$password_request_file" <<'PY'
import json
import os
import sys

with open(sys.argv[3], "w", encoding="utf-8") as request_file:
    json.dump(
        {
            "UserPoolId": sys.argv[1],
            "Username": sys.argv[2],
            "Password": os.environ["DEV_PASSWORD"],
            "Permanent": True,
        },
        request_file,
    )
PY
  aws cognito-idp admin-set-user-password --cli-input-json "file://$password_request_file"
  aws cognito-idp admin-add-user-to-group --user-pool-id "$USER_POOL_ID" --username "$email" --group-name "${pair##*:}"
  echo "created $email"
done
