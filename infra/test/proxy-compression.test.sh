#!/usr/bin/env bash
#
# Tests for infra/server/proxy-compression.sh and for the site files the server
# scripts write (#4643).
#
# WHY THIS EXISTS
#   The script edits the live site files of production. Its rollback claim,
#   "`off` gives back exactly the file `on` started from", and "a config Caddy
#   refuses is undone" are only ever needed when something is already wrong.
#
# USAGE
#   bash infra/test/proxy-compression.test.sh
#   CADDY=/path/to/caddy bash infra/test/proxy-compression.test.sh   # also validates
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER="$SCRIPT_DIR/../server"
TOGGLE="$SERVER/proxy-compression.sh"

pass=0; fail=0
ok()  { printf '  \033[32mok\033[0m   %s\n' "$1"; pass=$((pass + 1)); }
bad() { printf '  \033[31mFAIL\033[0m %s\n' "$1"; fail=$((fail + 1)); }
eq() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 — expected '$2', got '$3'"; fi; }
same() { if cmp -s "$2" "$3"; then ok "$1"; else bad "$1"; diff "$2" "$3" | sed 's/^/       /'; fi; }

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
SITES="$TMP/sites"; mkdir "$SITES"
toggle() { CADDY_SITES_DIR="$SITES" CADDY_RELOAD_CMD="${RELOAD:-true}" bash "$TOGGLE" "$@" 2>&1; }

cat > "$SITES/app.example.caddy" <<'EOF'
# Managed by infra/server/bootstrap.sh — do not edit by hand.
app.example {
    reverse_proxy 127.0.0.1:3200
}
EOF
# Hand-written, with the request limit an operator added (#3210).
cat > "$SITES/market.example.caddy" <<'EOF'
market.example {
	request_body {
		max_size 40MB
	}
	reverse_proxy 127.0.0.1:3200
}
EOF
cat > "$SITES/pool.example.caddy" <<'EOF'
pool.example {
    reverse_proxy 127.0.0.1:3200 127.0.0.1:3210 {
        lb_policy round_robin
    }
}
EOF
cat > "$SITES/preview.example.caddy" <<'EOF'
preview.example {
    reverse_proxy 127.0.0.1:3201
}
EOF
cat > "$SITES/topic.example.caddy" <<'EOF'
topic.example {
    reverse_proxy 127.0.0.1:32001
}
EOF
cp -r "$SITES" "$TMP/before"

printf '\nOn\n'
toggle on --port 3200 >/dev/null || bad 'on failed'
cat > "$TMP/want" <<'EOF'
# Managed by infra/server/bootstrap.sh — do not edit by hand.
app.example {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3200 {
        header_up Accept-Encoding identity
    }
}
EOF
same 'a plain site gets both lines' "$TMP/want" "$SITES/app.example.caddy"
eq 'a hand-written site keeps its other lines' 1 "$(grep -c 'max_size 40MB' "$SITES/market.example.caddy")"
eq 'the replica pool keeps its settings' 1 "$(grep -c 'lb_policy round_robin' "$SITES/pool.example.caddy")"
for f in market pool; do
  eq "$f: both lines, once each" '1 1' "$(grep -c 'encode zstd gzip' "$SITES/$f.example.caddy") $(grep -c 'header_up Accept-Encoding identity' "$SITES/$f.example.caddy")"
done
same 'another port is untouched' "$TMP/before/preview.example.caddy" "$SITES/preview.example.caddy"
same 'a port that only starts the same is untouched' "$TMP/before/topic.example.caddy" "$SITES/topic.example.caddy"
eq 'status says on' 3 "$(toggle status --port 3200 | grep -c '^on ')"
cp -r "$SITES" "$TMP/on"
toggle on --port 3200 >/dev/null
if diff -r "$TMP/on" "$SITES" >/dev/null; then ok 'on twice changes nothing'; else bad 'on twice changed a file'; fi
if [ -n "${CADDY:-}" ]; then
  { printf '{\n  auto_https off\n}\n'; cat "$SITES"/*.caddy; } > "$TMP/Caddyfile"
  if "$CADDY" validate --adapter caddyfile --config "$TMP/Caddyfile" >/dev/null 2>&1; then ok 'caddy accepts the result'; else bad 'caddy refuses the result'; fi
fi

printf '\nOff (the rollback)\n'
toggle off --port 3200 >/dev/null || bad 'off failed'
if diff -r "$TMP/before" "$SITES" >/dev/null; then ok 'off gives back every file exactly'; else bad 'off did not restore the files'; fi
eq 'status says off' 3 "$(toggle status --port 3200 | grep -c '^off ')"

printf '\nRefusals\n'
if RELOAD=false toggle on --port 3200 >/dev/null; then bad 'a rejected config must fail'; else ok 'a rejected config fails'; fi
if diff -r "$TMP/before" "$SITES" >/dev/null; then ok 'a rejected config is undone'; else bad 'a rejected config stayed on disk'; fi
if toggle on --port 9999 >/dev/null; then bad 'an unknown port must fail'; else ok 'a port no site uses is refused'; fi
if toggle on >/dev/null; then bad 'a missing port must fail'; else ok 'a missing port is refused'; fi

# The scripts that WRITE site files must produce what `on` produces; with one of
# the two lines missing the app compresses again, and nothing would look wrong.
printf '\nGenerated site files\n'
eq 'bootstrap.sh writes both lines' '1 1' "$(grep -c 'encode zstd gzip' "$SERVER/bootstrap.sh") $(grep -c 'header_up Accept-Encoding identity' "$SERVER/bootstrap.sh")"
for ports in "3200" "3200 3210"; do
  rm -f "$SITES"/*
  ROUTER=caddy CADDY_SITES_DIR="$SITES" CADDY_RELOAD_CMD=true bash "$SERVER/replica-route.sh" --host app.example --ports "$ports" >/dev/null 2>&1
  cp "$SITES/app.example.caddy" "$TMP/written"
  toggle on --port 3200 >/dev/null
  same "replica-route.sh [$ports] writes the same as on" "$TMP/written" "$SITES/app.example.caddy"
done

printf '\n%s passed, %s failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
