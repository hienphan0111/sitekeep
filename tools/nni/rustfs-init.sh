#!/bin/sh
# One-shot provisioning for the dedicated RustFS service (rc 0.1.38 + jq).
# Only this job and RustFS itself need the administrator credentials.
set -eu
umask 077
: "${RUSTFS_ACCESS_KEY:?}" "${RUSTFS_SECRET_KEY:?}" "${CDE_S3_ENDPOINT:?}" "${CDE_S3_BUCKET:?}"
: "${CDE_S3_ACCESS_KEY_ID:?}" "${CDE_S3_SECRET_ACCESS_KEY:?}" "${NNI_BACKUP_ACCESS_KEY:?}" "${NNI_BACKUP_SECRET_KEY:?}"

fail() { echo "RustFS init: $1" >&2; exit 1; }
test "$CDE_S3_BUCKET" = nni-cde || fail "expected a dedicated nni-cde bucket"
for key in "$RUSTFS_ACCESS_KEY" "$CDE_S3_ACCESS_KEY_ID" "$NNI_BACKUP_ACCESS_KEY"; do
  case "$key" in -*|*[!A-Za-z0-9_-]*|rustfsadmin) fail "invalid or default access key" ;; esac
done
distinct() { test "$1" != "$2" && test "$1" != "$3" && test "$2" != "$3"; }
distinct "$RUSTFS_ACCESS_KEY" "$CDE_S3_ACCESS_KEY_ID" "$NNI_BACKUP_ACCESS_KEY" || fail "use three distinct identities"
distinct "$RUSTFS_SECRET_KEY" "$CDE_S3_SECRET_ACCESS_KEY" "$NNI_BACKUP_SECRET_KEY" || fail "use separate secrets"

# Keep rc's alias file private and out of all persistent volumes and logs.
HOME=$(mktemp -d /tmp/nni-iam.XXXXXXXX)
export HOME
export XDG_CONFIG_HOME="$HOME/.config"
trap 'rm -rf "$HOME"' EXIT
run() { rc "$@" >/dev/null 2>&1; }
admin() { rc --json admin "$@" 2>/dev/null; }
run alias set --bucket-lookup path root "$CDE_S3_ENDPOINT" "$RUSTFS_ACCESS_KEY" "$RUSTFS_SECRET_KEY" ||
  fail "administrator sign-in failed; check service readiness and credentials"
run bucket create --ignore-existing "root/$CDE_S3_BUCKET" || fail "private bucket unavailable"
rc --json bucket anonymous get "root/$CDE_S3_BUCKET" > "$HOME/access" 2>/dev/null &&
  jq -e '.permission == "private"' "$HOME/access" >/dev/null ||
  fail "cannot verify private bucket access"

cat > "$HOME/app.json" <<'JSON'
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Resource": ["arn:aws:s3:::nni-cde"],
      "Action": ["s3:GetBucketLocation", "s3:ListBucket", "s3:ListBucketMultipartUploads"] },
    { "Effect": "Allow", "Resource": ["arn:aws:s3:::nni-cde/*"],
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject", "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"] }
  ]
}
JSON
cat > "$HOME/backup.json" <<'JSON'
{
  "Version": "2012-10-17",
  "Statement": [
    { "Effect": "Allow", "Resource": ["arn:aws:s3:::nni-cde"],
      "Action": ["s3:GetBucketLocation", "s3:ListBucket"] },
    { "Effect": "Allow", "Resource": ["arn:aws:s3:::nni-cde/*"], "Action": ["s3:GetObject"] }
  ]
}
JSON

provision() {
  role=$1
  policy="nni-cde-$role-v1"
  # Refuse conflicting policies. Recreating a policy in RustFS can overwrite it.
  if ! admin policy info root "$policy" > "$HOME/policy"; then
    admin policy ls root > "$HOME/list" || fail "cannot list policies"
    jq -e --arg name "$policy" '.policies | type == "array" and index($name) == null' "$HOME/list" >/dev/null ||
      fail "cannot inspect existing $role policy"
    run admin policy create root "$policy" "$HOME/$role.json" || fail "cannot create $role policy"
    admin policy info root "$policy" > "$HOME/policy" || fail "cannot verify $role policy"
  fi
  jq -e --slurpfile expected "$HOME/$role.json" '
    def canon: .Statement |= map(.Action |= sort | .Resource |= sort);
    (.policy.policy | canon) == ($expected[0] | canon)
  ' "$HOME/policy" >/dev/null || fail "unexpected $role policy; check the dedicated instance"

  # Never call user add on an existing identity, even if the supplied password is wrong.
  admin user ls root > "$HOME/users" || fail "cannot list identities"
  jq -e '.users | type == "array" and all(.[]; .accessKey | type == "string")' "$HOME/users" >/dev/null ||
    fail "unsupported identity list"
  if jq -e --arg key "$2" 'all(.users[]; .accessKey != $key)' "$HOME/users" >/dev/null; then
    run admin user add root "$2" "$3" || fail "cannot create $role identity"
  fi
  admin user info root "$2" > "$HOME/user" || fail "cannot inspect $role identity"
  jq -e --arg policy "$policy" '
    .status == "enabled" and .memberOf == [] and (.policies == [] or .policies == [$policy])
  ' "$HOME/user" >/dev/null || fail "unexpected existing permissions for $role"
  if jq -e '.policies == []' "$HOME/user" >/dev/null; then
    run admin policy attach root "$policy" --user "$2" || fail "cannot attach $role policy"
  fi
  run alias set --bucket-lookup path "$role" "$CDE_S3_ENDPOINT" "$2" "$3" &&
    run object list "$role/$CDE_S3_BUCKET/.sitekeep-probe/" ||
    fail "$role access check failed; existing passwords were not reset"
}

provision app "$CDE_S3_ACCESS_KEY_ID" "$CDE_S3_SECRET_ACCESS_KEY"
provision backup "$NNI_BACKUP_ACCESS_KEY" "$NNI_BACKUP_SECRET_KEY"
echo "RustFS: private nni-cde bucket and scoped app and read-only backup access ready."
