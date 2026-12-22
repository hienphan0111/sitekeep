#!/bin/sh
# Run in the PostgreSQL 17 client container. Original files live on the local volume.
set -eu
umask 077
: "${PGDATABASE:?}" "${PGUSER:?}"
root=/backups
snapshot() {
  test -d /data/storage || { echo "Storage is not mounted." >&2; exit 2; }
  id=$(date -u +%Y%m%dT%H%M%SZ)
  tmp="$root/.$id.pending"
  test ! -e "$root/$id"
  mkdir "$tmp"
  pg_dump --no-owner --no-acl -Fc -f "$tmp/db.dump"
  tar -cf "$tmp/storage.tar" -C /data storage
  pg_restore --list "$tmp/db.dump" >/dev/null
  (cd "$tmp"; sha256sum db.dump storage.tar >SHA256SUMS)
  mv "$tmp" "$root/$id"
  echo "$id"
}
case "${1:-once}" in
  once) snapshot ;;
  daily)
    until test -d /data/storage; do sleep 15; done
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
