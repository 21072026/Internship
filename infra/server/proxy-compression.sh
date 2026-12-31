#!/usr/bin/env bash
#
# Move response compression from the app process to Caddy, or back (#4643).
#
# WHY
#   Next gzips every response inside the Node process that also renders the
#   pages, and that single process is what limits an environment's capacity.
#   Caddy is a separate process on the other cores, it compresses for less CPU,
#   and it also covers what Next leaves alone (JSON from /api/*).
#
# WHAT IT WRITES, in every site block that proxies to the given port:
#
#     encode zstd gzip
#     reverse_proxy 127.0.0.1:3200 {
#         header_up Accept-Encoding identity
#     }
#
#   BOTH lines are needed. Without `header_up`, Next still compresses and
#   `encode` passes its output through. DELETING the header instead
#   (`header_up -Accept-Encoding`) is worse than doing nothing: Go's HTTP client
#   then asks for gzip by itself, so the body is compressed in Node, unpacked in
#   Caddy and compressed again.
#
#   Next's own `compress` stays on: it only answers what a client asks for, so a
#   deployment behind another proxy keeps its compression.
#
# USAGE
#   sudo infra/server/proxy-compression.sh status --port 3200
#   sudo infra/server/proxy-compression.sh on     --port 3200
#   sudo infra/server/proxy-compression.sh off    --port 3200   # the rollback
#
#   Selecting by port covers every hostname of an environment (the marketing
#   hosts share prod's and preview's port) without naming one. Other lines in a
#   site block (`tls`, `request_body`, the replica pool) are left as they are.
#   A reload drops no connection. A config Caddy refuses is undone at once.
#
# ENV
#   CADDY_SITES_DIR   (default /etc/caddy/sites)
#   CADDY_RELOAD_CMD  (default "caddy validate … && systemctl reload caddy")
#
set -euo pipefail

usage() { echo "Usage: $0 on|off|status --port <port>" >&2; exit 2; }

MODE="${1:-}"
case "$MODE" in on|off|status) shift ;; *) usage ;; esac
PORT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --port) [ $# -ge 2 ] || usage; PORT="$2"; shift 2 ;;
    *) usage ;;
  esac
done
case "$PORT" in ''|*[!0-9]*) usage ;; esac

CADDY_SITES_DIR="${CADDY_SITES_DIR:-/etc/caddy/sites}"
CADDY_RELOAD_CMD="${CADDY_RELOAD_CMD:-caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy}"

ENCODE='encode zstd gzip'
IDENTITY='header_up Accept-Encoding identity'

# Always strip our two lines first, then add them for `on`: that makes both
# directions idempotent and `off` the exact inverse of `on`.
strip() {
  awk -v encode="$ENCODE" -v identity="$IDENTITY" '
    { line = $0; sub(/^[ \t]+/, "", line); sub(/[ \t]+$/, "", line) }
    line == encode || line == identity { next }
    held != "" {
      if (line == "}") { sub(/[ \t]*\{[ \t]*$/, "", held); print held; held = ""; next }
      print held; held = ""
    }
    line ~ /^reverse_proxy .*\{$/ { held = $0; next }
    { print }
    END { if (held != "") print held }
  ' "$1"
}
add() {
  awk -v encode="$ENCODE" -v identity="$IDENTITY" -v port="$PORT" '
    $1 == "reverse_proxy" && $0 ~ ("127\\.0\\.0\\.1:" port "([ \t]|$)") {
      indent = $0; sub(/reverse_proxy.*/, "", indent)
      print indent encode
      if ($0 ~ /\{[ \t]*$/) { print; print indent "    " identity }
      else { print $0 " {"; print indent "    " identity; print indent "}" }
      next
    }
    { print }
  '
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/old" "$work/new"

found=0
changed=()
for file in "$CADDY_SITES_DIR"/*.caddy; do
  [ -f "$file" ] || continue
  grep -Eq "^[[:space:]]*reverse_proxy .*127\.0\.0\.1:${PORT}([[:space:]]|\$)" "$file" || continue
  found=$((found + 1))
  name="$(basename "$file")"
  if [ "$MODE" = status ]; then
    if grep -qF "$ENCODE" "$file" && grep -qF "$IDENTITY" "$file"; then echo "on   $name"; else echo "off  $name"; fi
    continue
  fi
  if [ "$MODE" = on ]; then strip "$file" | add > "$work/new/$name"; else strip "$file" > "$work/new/$name"; fi
  if cmp -s "$file" "$work/new/$name"; then echo "==> ${name}: already ${MODE}"; continue; fi
  cp "$file" "$work/old/$name"
  changed+=("$name")
done
[ "$found" -gt 0 ] || { echo "ERROR: no site in ${CADDY_SITES_DIR} proxies to 127.0.0.1:${PORT}" >&2; exit 1; }
[ "$MODE" != status ] || exit 0
[ "${#changed[@]}" -gt 0 ] || exit 0

# `cat >` and not `mv`: the file keeps its owner and mode.
for name in "${changed[@]}"; do cat "$work/new/$name" > "$CADDY_SITES_DIR/$name"; done

# One config serves the whole box, so a refused file must not stay (#2213).
if ! eval "$CADDY_RELOAD_CMD"; then
  for name in "${changed[@]}"; do cat "$work/old/$name" > "$CADDY_SITES_DIR/$name"; done
  eval "$CADDY_RELOAD_CMD" || true
  echo "ERROR: caddy rejected the change; every site file was restored" >&2
  exit 1
fi
printf '==> %s: compression in Caddy is '"$MODE"'\n' "${changed[@]}"
