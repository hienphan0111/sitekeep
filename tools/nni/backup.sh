#!/bin/sh
# PostgreSQL 17 client. The S3 mode additionally uses the pinned rclone binary.
set -eu
umask 077
: "${PGDATABASE:?}" "${PGUSER:?}"
root=/backups
managed=0
check_versions() {
  if test -s versions.sha256; then
    if grep -Evq '^[0-9a-f]{64}  storage/([a-zA-Z0-9_-][a-zA-Z0-9_.-]*/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$' versions.sha256 ||
       ! sha256sum -cs versions.sha256; then
      echo "Missing or invalid S3 file version." >&2; exit 2
    fi
  fi
}
latest() {
  newest=
  for dir in "$root"/[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z; do
    test -d "$dir" && newest=$dir
  done
  test -n "$newest" || { echo "No completed snapshot." >&2; exit 2; }
  for item in db.dump storage.tar SHA256SUMS; do
    test -s "$newest/$item" || { echo "Missing or empty $item." >&2; exit 2; }
  done
  age=$(( $(date -u +%s) - $(stat -c %Y "$newest/SHA256SUMS") ))
  test "$age" -ge -300 && test "$age" -le 108000 || { echo "Snapshot age invalid or over 30 hours." >&2; exit 2; }
}
copy_s3() (
  cd "$tmp"
  : "${CDE_S3_ENDPOINT:?}" "${CDE_S3_BUCKET:?}" "${CDE_S3_PREFIX:?}" "${CDE_S3_STORAGE_ID:?}"
  : "${CDE_S3_ACCESS_KEY_ID:?}" "${CDE_S3_SECRET_ACCESS_KEY:?}"
  export RCLONE_CONFIG=/dev/null RCLONE_CONFIG_NNI_TYPE=s3 RCLONE_CONFIG_NNI_PROVIDER=Other
  export RCLONE_CONFIG_NNI_ENDPOINT="$CDE_S3_ENDPOINT" RCLONE_CONFIG_NNI_REGION="${CDE_S3_REGION:-us-east-1}"
  export RCLONE_CONFIG_NNI_ACCESS_KEY_ID="$CDE_S3_ACCESS_KEY_ID" RCLONE_CONFIG_NNI_SECRET_ACCESS_KEY="$CDE_S3_SECRET_ACCESS_KEY"
  export RCLONE_CONFIG_NNI_FORCE_PATH_STYLE=true RCLONE_CONFIG_NNI_NO_CHECK_BUCKET=true
  remote="nni:$CDE_S3_BUCKET/$CDE_S3_PREFIX"
  marker=$(rclone cat "$remote/.nni-storage-id" 2>/dev/null) || { echo "Cannot read S3 storage identity." >&2; exit 2; }
  test "$marker" = "$CDE_S3_STORAGE_ID" || { echo "Wrong S3 storage identity." >&2; exit 2; }
  if test "$managed" = 1; then
    # Include the staging copy and archive, plus file-system and tar overhead.
    summary=$(rclone size --json "$remote" 2>/dev/null)
    bytes=$(echo "$summary" | sed -nE 's/^.*"bytes":([0-9]+).*$/\1/p')
    count=$(echo "$summary" | sed -nE 's/^.*"count":([0-9]+).*$/\1/p')
    test -n "$bytes" && test -n "$count" || exit 2
    require_space "$((2 * bytes + 8192 * count + db_size))"
  fi

  # The digest list and database dump must cover exactly the same committed versions.
  psql -XqAt -v ON_ERROR_STOP=1 <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_export_snapshot() AS snap \gset
\setenv NNI_SNAPSHOT :snap
\! pg_dump --snapshot="$NNI_SNAPSHOT" --no-owner --no-acl -Fc -f db.dump
\if :SHELL_ERROR
  DO $$ BEGIN RAISE EXCEPTION 'pg_dump failed'; END $$;
\endif
SELECT sha256 || '  storage/' || storage_key FROM public.file_versions \g versions.sha256
COMMIT;
SQL
  mkdir storage
  rclone copy "$remote" storage --exclude '/.nni-storage-id' --transfers 2 --retries 2 >/dev/null 2>&1 ||
    { echo "S3 download failed." >&2; exit 2; }
  check_versions
  if test "$managed" = 1; then
    require_space "$((bytes + 1024 * count))"
  fi
  # Restoring this tar to a local volume must work for the application user (node).
  chown -R 1000:1000 storage
  tar -cf storage.tar storage
  rm -r storage versions.sha256
)
snapshot() (
  id=$(date -u +%Y%m%dT%H%M%SZ)
  tmp="$root/.$id.pending"
  test ! -e "$root/$id"
  mkdir "$tmp"
  trap 'rm -rf "$tmp"' EXIT
  if test "$managed" = 1; then
    db_size=$(psql -XqAt -v ON_ERROR_STOP=1 -c 'SELECT pg_database_size(current_database())')
    require_space "$db_size"
  fi
  case "${CDE_STORAGE:-local}" in
    local)
      test -d /data/storage || { echo "Storage is not mounted." >&2; exit 2; }
      if test "$managed" = 1; then
        kb=$(du -sk /data/storage | cut -f1)
        require_space "$((kb * 1024 + db_size))"
      fi
      pg_dump --no-owner --no-acl -Fc -f "$tmp/db.dump"
      tar -cf "$tmp/storage.tar" -C /data storage ;;
    s3) copy_s3 ;;
    *) echo "Unsupported backup storage." >&2; exit 2 ;;
  esac
  pg_restore --list "$tmp/db.dump" >/dev/null
  (cd "$tmp"; sha256sum db.dump storage.tar >SHA256SUMS)
  mv "$tmp" "$root/$id"
  trap - EXIT
  echo "$id"
)
case "${1:-once}" in
  health) latest; basename "$newest" ;;
  verify) latest; cd "$newest"; sha256sum -c SHA256SUMS; pg_restore --list db.dump >/dev/null; basename "$newest" ;;
  once) snapshot ;;
  managed) . /ops/backup-managed.sh; supervise ;;
  daily)
    if test "${CDE_STORAGE:-local}" = local; then
      until test -d /data/storage; do sleep 15; done
    fi
    while :; do snapshot; sleep 86400; done ;;
  restore)
    id=${2:?missing snapshot ID}
    case "$id" in *[!0-9TZ]*|'') exit 2;; esac
    cd "$root/$id"
    sha256sum -c SHA256SUMS
    test ! -e /restore/storage || { echo "Destination already in use" >&2; exit 2; }
    test -z "$(ls -A /restore)" || exit 2
    tables=$(psql -XAt -v ON_ERROR_STOP=1 -c "select count(*) from pg_tables where schemaname not in ('pg_catalog','information_schema')")
    test "$tables" = 0 || { echo "Refusing a nonempty database" >&2; exit 2; }
    tar -xf storage.tar -C /restore
    test -d /restore/storage
    pg_restore --single-transaction --exit-on-error --no-owner --no-acl -d "$PGDATABASE" db.dump ;;
  *) exit 2 ;;
esac
