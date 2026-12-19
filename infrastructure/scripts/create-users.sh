#!/usr/bin/env bash
# Usage: USER_POOL_ID=... DEV_PASSWORD='...' [CENTRE_OPERATOR_CENTER_ID=C101] ./create-users.sh
set -euo pipefail

: "${USER_POOL_ID:?USER_POOL_ID is required}"
: "${DEV_PASSWORD:?DEV_PASSWORD is required}"

CENTRE_OPERATOR_CENTER_ID="${CENTRE_OPERATOR_CENTER_ID:-C101}"
if [[ ! "$CENTRE_OPERATOR_CENTER_ID" =~ ^[A-Za-z0-9_-]+$ ]]; then
  echo "ERROR: CENTRE_OPERATOR_CENTER_ID must match ^[A-Za-z0-9_-]+$ (got '$CENTRE_OPERATOR_CENTER_ID')." >&2
  exit 1
fi

command -v aws >/dev/null 2>&1 || {
  echo "ERROR: aws CLI is required." >&2
  exit 1
}
python_bin="${PYTHON_BIN:-python3}"
if [[ "${OSTYPE:-}" == msys* || "${OSTYPE:-}" == cygwin* ]] && command -v python >/dev/null 2>&1; then
  # Windows commonly installs `python.exe` but provides a broken `python3.exe`
  # Microsoft Store alias. Prefer the installed interpreter under Git Bash.
  python_bin="${PYTHON_BIN:-python}"
fi
command -v "$python_bin" >/dev/null 2>&1 || {
  echo "ERROR: $python_bin is required." >&2
  exit 1
}

schema_names="$(aws cognito-idp describe-user-pool \
  --user-pool-id "$USER_POOL_ID" \
  --query 'UserPool.SchemaAttributes[].Name' \
  --output text)"

has_center_id_attr="false"
for attr_name in $schema_names; do
  if [[ "$attr_name" == "custom:centerId" ]]; then
    has_center_id_attr="true"
    break
  fi
done

if [[ "$has_center_id_attr" != "true" ]]; then
  echo "ERROR: Cognito UserPool '$USER_POOL_ID' does not define custom attribute 'custom:centerId'." >&2
  echo "Deploy the updated infrastructure/template.yaml (sam deploy) before running create-users.sh." >&2
  exit 1
fi

password_request_file="$(mktemp "${TMPDIR:-/tmp}/blanket-run-password.XXXXXX")"
chmod 600 "$password_request_file"
trap 'rm -f -- "$password_request_file"' EXIT

for pair in donor:DONOR centre:CENTRE_OPERATOR shelter:SHELTER_OPERATOR volunteer:VOLUNTEER admin:ADMIN; do
  role="${pair##*:}"
  email="${pair%%:*}@blanketrun.local"
  user_attributes=(Name=email,Value="$email" Name=email_verified,Value=true)
  if [[ "$role" == "CENTRE_OPERATOR" ]]; then
    user_attributes+=(Name=custom:centerId,Value="$CENTRE_OPERATOR_CENTER_ID")
  fi

  if aws cognito-idp admin-get-user --user-pool-id "$USER_POOL_ID" --username "$email" >/dev/null 2>&1; then
    aws cognito-idp admin-update-user-attributes \
      --user-pool-id "$USER_POOL_ID" \
      --username "$email" \
      --user-attributes "${user_attributes[@]}" >/dev/null
    action_label="updated"
  else
    aws cognito-idp admin-create-user \
      --user-pool-id "$USER_POOL_ID" \
      --username "$email" \
      --user-attributes "${user_attributes[@]}" \
      --message-action SUPPRESS >/dev/null
    action_label="created"
  fi

  "$python_bin" - "$USER_POOL_ID" "$email" "$password_request_file" <<'PY'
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
  aws cognito-idp admin-add-user-to-group --user-pool-id "$USER_POOL_ID" --username "$email" --group-name "$role"
  echo "${action_label} $email"
done
