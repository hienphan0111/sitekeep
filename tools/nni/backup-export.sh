#!/bin/sh
# A single, replaceable download cache. The source snapshots stay on /backups.
set -euo pipefail
umask 077
id=$1
printf '%s\n' "$id" | grep -Eq '^[0-9]{8}T[0-9]{6}Z$'
test -n "$NNI_AGE_RECIPIENT"
cd "/backups/$id"
sha256sum db.dump storage.tar | cmp -s - SHA256SUMS
out=/control/exports
mkdir -p "$out"
chmod 755 "$out"
set -- $(stat -f -c '%a %S' "$out")
needed=$(( $(stat -c %s db.dump) + $(stat -c %s storage.tar) ))
test "$(($1 * $2))" -gt "$((needed + needed/100 + 1073741824))" || exit 31
tmp=$(mktemp "$out/.encrypted-XXXXXXXX")
trap 'rm -f "$tmp" "$tmp.json"' EXIT
tar -cf - db.dump storage.tar SHA256SUMS | age -r "$NNI_AGE_RECIPIENT" > "$tmp"
bytes=$(stat -c %s "$tmp")
digest=$(sha256sum "$tmp" | cut -d' ' -f1)
printf '{"id":"%s","bytes":%s,"sha256":"%s"}\n' "$id" "$bytes" "$digest" > "$tmp.json"
chmod 644 "$tmp" "$tmp.json"
mv "$tmp" "$out/$id.tar.age"
mv "$tmp.json" /control/portable.json
trap - EXIT
for old in "$out"/????????T??????Z.tar.age; do
  if test "$old" != "$out/$id.tar.age" && test -f "$old"; then rm -f "$old"; fi
done
