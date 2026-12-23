#!/bin/sh
# Sourced only by backup.sh managed, in the PostgreSQL 17 Alpine backup image.
# Only inbox/ is writable by the web process. Never share /backups with it.
set -o pipefail
managed=1
control=/control
state=$control/.worker
request=$control/inbox/request
recovery=$root/.recovery

require_space() {
  # Reserve an extra GiB for the live system beyond the estimated working set.
  set -- "$1" $(stat -f -c '%a %S' "$root")
  if test "$1" -lt 0 || test "$(($2 * $3))" -lt "$(($1 + 1073741824))"; then
    echo "Not enough free space for this operation." >&2
    exit 31
  fi
}

fingerprint() (
  cd "$root/$1"
  stat -c '%i:%s:%y:%z' db.dump storage.tar SHA256SUMS
  sha256sum SHA256SUMS
)

verify_copy() (
  cd "$root/$1"
  for item in db.dump storage.tar SHA256SUMS; do
    test -f "$item" && test -s "$item" && test ! -L "$item" || exit 2
  done
  # Compare exactly two named hashes. Never interpret a path from the manifest.
  sha256sum db.dump storage.tar | cmp -s - SHA256SUMS
  pg_restore --list db.dump >/dev/null
  fingerprint "$1" >"$state/$1.verified"
)

recover_copy() (
  path=$root/$1
  mkdir -p "$recovery"
  chmod 711 "$recovery"
  # A crash can leave a pending directory. Require operator inspection before reuse.
  test -z "$(ls -A "$recovery")" || exit 32
  # Estimate space from the uncompressed dump, with room for indexes and WAL.
  sql_bytes=$(pg_restore -f - "$path/db.dump" | wc -c)
  tar_bytes=$(stat -c %s "$path/storage.tar")
  require_space "$((sql_bytes * 4 + tar_bytes * 2))"
  # Only regular files and directories rooted at storage/. Reject links and traversals.
  tar -tvf "$path/storage.tar" | awk '/^[d-]/{next} {exit 1}'
  tar -tf "$path/storage.tar" | awk '!/^storage\/([A-Za-z0-9_-][A-Za-z0-9_.-]*\/)*([A-Za-z0-9_-][A-Za-z0-9_.-]*)?$/ {exit 1}'
  stage=$(mktemp -d "$recovery/.pending-XXXXXX")
  db=$stage/pgdata
  # Strip production credentials, host and port, even for PostgreSQL subprocesses.
  private_pg() {
    gosu postgres env -i PATH="$PATH" LANG="$LANG" PGHOST="$db" PGUSER=cde PGDATABASE=cde "$@" 9>&-
  }
  cleanup_recovery() {
    if test -f "$db/postmaster.pid"; then
      private_pg pg_ctl -D "$db" -m fast -w stop >&2 || return 1
    fi
    rm -rf "$stage"
  }
  trap cleanup_recovery EXIT
  cd "$stage"
  mkdir files
  chown 1000:1000 files
  (cd files; gosu 1000:1000 env -i PATH="$PATH" tar -xokf -) <"$path/storage.tar"
  test -d files/storage
  mv files/storage storage
  rmdir files
  chown postgres:postgres "$stage"
  private_pg initdb -D "$db" -U cde --auth-local=trust --auth-host=reject -E UTF8 >/dev/null
  # No TCP listeners. The sole Unix socket lives in the private 0700 data directory.
  printf "listen_addresses = ''\nunix_socket_directories = '%s'\nunix_socket_permissions = 0700\n" "$db" >>"$db/postgresql.conf"
  private_pg pg_ctl -D "$db" -l "$db/recovery.log" -w start >/dev/null
  private_pg createdb cde
  private_pg pg_restore --exit-on-error --no-owner --no-acl --single-transaction -d cde <"$path/db.dump"
  private_pg psql -XqAt -v ON_ERROR_STOP=1 -c "SELECT sha256 || '  storage/' || storage_key FROM public.file_versions" >versions.sha256
  private_pg pg_ctl -D "$db" -w stop >/dev/null
  check_versions
  rm versions.sha256
  printf "unix_socket_directories = '%s'\n" "$recovery/$1/pgdata" >>"$db/postgresql.conf"
  cd "$recovery"
  mv -T "$stage" "$recovery/$1"
  trap - EXIT
)

# Only the worker writes these files. Publish complete, non-secret JSON atomically.
publish() {
  chmod 644 "$state/$1.tmp"
  mv -f "$state/$1.tmp" "$control/$1.json"
}

all_copies() {
  for dir in "$root"/[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z; do
    if test -d "$dir" && test ! -L "$dir"; then
      echo "${dir##*/}"
    fi
  done
}

report_schedule() (
  all_copies >"$state/copies"
  last=$(tail -1 "$state/copies")
  last_iso=null
  if test -n "$last"; then
    last_iso=\"$(date -u -d "$last" -D '%Y%m%dT%H%M%SZ' +%FT%TZ)\"
  fi
  printf '{"lastSuccessAt":%s,"nextAt":"%s","copies":%d,"schedule":"24h","lastError":%s}\n' \
    "$last_iso" "$(date -u -d "@$next" +%FT%TZ)" "$(wc -l <"$state/copies")" "$1" >"$state/schedule.tmp"
  publish schedule
)

report_status() (
  set -- $(stat -f -c '%b %a %S' "$root")
  {
    printf '{"updatedAt":%d,"totalBytes":%d,"freeBytes":%d,"job":' "$(date +%s)" "$(($1 * $3))" "$(($2 * $3))"
    if test -f "$state/job"; then
      read -r uuid action target phase error <"$state/job"
      if test "$target" = -; then target=null; else target=\"$target\"; fi
      printf '{"id":"%s","action":"%s","snapshot":%s,"state":"%s"' "$uuid" "$action" "$target" "$phase"
      if test -n "$error"; then printf ',"error":"%s"' "$error"; fi
      printf '}'
    else
      printf null
    fi
    printf ',"snapshots":['
    sep=
    all_copies | tail -365 | while read -r id; do
      dir=$root/$id
      db_bytes=$(stat -c %s "$dir/db.dump" 2>/dev/null || echo 0)
      file_bytes=$(stat -c %s "$dir/storage.tar" 2>/dev/null || echo 0)
      verified=false
      restored=false
      if test -f "$state/$id.verified" && fingerprint "$id" 2>/dev/null | cmp -s - "$state/$id.verified"; then verified=true; fi
      if test -d "$recovery/$id"; then restored=true; fi
      printf '%s{"id":"%s","dbBytes":%d,"fileBytes":%d,"verified":%s,"restored":%s}' \
        "$sep" "$id" "$db_bytes" "$file_bytes" "$verified" "$restored"
      sep=,
    done
    printf ']}\n'
  } >"$state/status.tmp"
  publish status
)

record_job() {
  printf '%s %s %s %s %s\n' "$uuid" "$action" "$target" "$1" "${2:-}" >"$state/job.tmp"
  mv -f "$state/job.tmp" "$state/job"
  report_status
}

# Keep set -e effective inside the actual job. Capture the exit code using wait
# instead of executing the function in an if/|| context that would disable it.
execute_job() (
  if test "$action" = snapshot; then
    if test -d "$root/$(date -u +%Y%m%dT%H%M%SZ)"; then sleep 1; fi
    snapshot >"$state/new-id"
    id=$(cat "$state/new-id")
    echo "$id"
    if test -n "${NNI_AGE_RECIPIENT:-}"; then
      if ! sh /ops/backup-export.sh "$id"; then echo 'Offsite encryption failed' >&2; fi
    fi
  else
    rm -f "$state/$target.verified"
    verify_copy "$target" &
    wait "$!" || exit 33
    if test "$action" = restore; then recover_copy "$target"; fi
  fi
)

run_job() {
  execute_job &
  error=
  wait "$!" || case "$?" in
    31) error=low_space ;;
    32) error=recovery_exists ;;
    33) error=verify_failed ;;
    *) error=${action}_failed ;;
  esac
  if test "$action" = snapshot; then
    if test -z "$error"; then
      target=$(cat "$state/new-id")
      report_schedule null
    elif test "$1" = scheduled; then
      next=$(( $(date +%s) + 3600 ))
      report_schedule "\"$error\""
    fi
  fi
}

process_request() (
  # Pin the node-created inode in a private directory before reading anything.
  # The hard link does not follow symlinks, including during replacement races.
  claim=$state/claimed
  rm -f "$claim"
  ln -T "$request" "$claim" 2>/dev/null || exit 0
  trap 'if test "$claim" -ef "$request" || test -L "$request"; then rm -f "$request"; fi; rm -f "$claim"' EXIT
  test -f "$claim" && test ! -L "$claim" || exit 0
  line=$(head -c 80 "$claim")
  test "$(stat -c %s "$claim")" -eq "$((${#line} + 1))" || exit 0
  case "$line" in *'
'*) exit 0 ;; esac
  printf '%s\n' "$line" | grep -Eq '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12} (snapshot -|(verify|restore) [0-9]{8}T[0-9]{6}Z)$' || exit 0
  read -r uuid action target <<EOF
$line
EOF
  if test -s "$state/job" && test "$(cut -d' ' -f1 "$state/job")" = "$uuid"; then exit 0; fi
  record_job running
  run_job manual
  if test -n "$error"; then record_job failed "$error"; else record_job succeeded; fi
)

supervise() {
  test -d "$control" && test -d "$root" || exit 2
  chmod 755 "$control"
  mkdir -p "$state" "$control/inbox"
  chmod 700 "$state" "$control/inbox"
  chown 1000:1000 "$control/inbox"
  exec 9>"$state/lock"
  flock -n 9 || { echo 'Another backup worker is running.' >&2; exit 2; }
  if test -f "$state/job"; then
    read -r uuid action target phase error <"$state/job"
    if test "$phase" = running; then record_job failed interrupted; fi
  fi
  next=0
  refresh=0
  while :; do
    now=$(date +%s)
    if test "$now" -ge "$next"; then
      next=$((now + 86400))
      action=snapshot
      run_job scheduled
      report_status
      refresh=$((now + 30))
    fi
    if test -e "$request" || test -L "$request"; then process_request; fi
    if test "$now" -ge "$refresh"; then
      report_status
      refresh=$((now + 30))
    fi
    sleep 2
  done
}
