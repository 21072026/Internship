#!/usr/bin/env bash
# Hold a container swap while a load test measures this server (#4991).
#
# The other half of scripts/wait-for-deploys.mjs. The load test waits for a swap
# that is running; this keeps a new one from starting under it. Each deploy job
# runs it right before its first docker command. It holds the box's only runner,
# so nothing else starts either.
#
# Never fails and never blocks for long: after LOAD_TEST_WAIT_MAX_S, or when
# GitHub cannot be read, the deploy goes ahead. A manual dispatch of a deploy
# workflow skips this step, so an urgent fix does not wait.
#
# Env: GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_API_URL,
#      LOAD_TEST_WAIT_MAX_S, LOAD_TEST_WAIT_POLL_S.
# Unit tests: scripts/test/wait-for-deploys.test.mjs
set -uo pipefail

API="${GITHUB_API_URL:-https://api.github.com}/repos/${GITHUB_REPOSITORY}/actions"
MAX_S="${LOAD_TEST_WAIT_MAX_S:-600}"
POLL_S="${LOAD_TEST_WAIT_POLL_S:-15}"
WORKFLOWS=(k6-load.yml k6-auth-load.yml stress.yml)

get() {
  curl -fsS --max-time 15 -H "Authorization: Bearer ${GH_TOKEN:-}" \
    -H 'Accept: application/vnd.github+json' "$API/$1"
}

# Prints the URL of each load-test job that waits for deploys or measures now.
# Non-zero when GitHub could not be read.
measuring() {
  local file ids id
  for file in "${WORKFLOWS[@]}"; do
    ids="$(get "workflows/$file/runs?per_page=10" \
      | jq -r '.workflow_runs[] | select(.status != "completed") | .id')" || return 1
    for id in $ids; do
      get "runs/$id/jobs?per_page=50" | jq -r '
        .jobs[] | select(.status == "in_progress")
        | select(any(.steps[]; .name == "Wait for running deploys"
                     and (.status == "in_progress" or .status == "completed")))
        | select(any(.steps[]; (.name | test("^Run (k6|stress test)")) and .status != "completed"))
        | .html_url' || return 1
    done
  done
}

start=$SECONDS
while :; do
  if ! active="$(measuring)"; then
    echo "::warning::The load-test runs could not be read; deploying without waiting."
    exit 0
  fi
  if [ -z "$active" ]; then
    echo "No load test is running (waited $((SECONDS - start))s)."
    exit 0
  fi
  if [ $((SECONDS - start + POLL_S)) -gt "$MAX_S" ]; then
    echo "::warning::A load test was still running after $((SECONDS - start))s; deploying anyway: $active"
    exit 0
  fi
  echo "waiting for a load test: $active"
  sleep "$POLL_S"
done
