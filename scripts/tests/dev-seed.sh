#!/usr/bin/env bash
# Boundary checks for the dev wrapper; no real Docker commands or server writes.
set -euo pipefail
repo=$(cd -- "$(dirname -- "$0")/../.." && pwd -P)
temp=$(mktemp -d)
cleanup() {
	rm -f -- "$temp/docker" "$temp/calls" "$temp/output" "$temp/state dir/progress file.json"
	rmdir -- "$temp/state dir" "$temp" 2>/dev/null || true
}
trap cleanup EXIT
mkdir -- "$temp/state dir"
cat > "$temp/docker" <<'DOCKER'
#!/usr/bin/env bash
set -euo pipefail
printf 'CALL\n' >> "$TEST_CALLS"
printf '%s\n' "$@" >> "$TEST_CALLS"
case " $* " in
  *' exec '*) exit "${TEST_READY_EXIT:-0}" ;;
  *' port '*) printf '%s\n' "${TEST_BINDING-0.0.0.0:43210}" ;;
  *' run '*)
    printf 'MOUNT=%s\nPROJECT=%s\n' "$SEED_MANIFEST_DIR" "$COMPOSE_PROJECT_NAME" >> "$TEST_CALLS"
    exit "${TEST_SEED_EXIT:-0}" ;;
  *) echo 'Unexpected Docker invocation' >&2; exit 99 ;;
esac
DOCKER
chmod +x "$temp/docker"
export PATH="$temp:$PATH" TEST_CALLS="$temp/calls"
export COMPOSE_PROJECT_NAME=elimin8-wrapper-test
export SEED_MANIFEST="$temp/state dir/progress file.json"
export COMPOSE_FILE='compose.yaml:compose.test.yaml' COMPOSE_PATH_SEPARATOR=:

bash "$repo/scripts/dev-seed.sh" > "$temp/output"
grep -Fx -- '--api-url' "$temp/calls" >/dev/null
grep -Fx -- 'http://backend:8080' "$temp/calls" >/dev/null
grep -Fx -- 'http://localhost:43210' "$temp/calls" >/dev/null
grep -Fx -- '/seed-state/progress file.json' "$temp/calls" >/dev/null
grep -Fx -- 'compose.test.yaml' "$temp/calls" >/dev/null
grep -Fx -- 'compose.seed.yaml' "$temp/calls" >/dev/null
grep -Fx -- 'PROJECT=elimin8-wrapper-test' "$temp/calls" >/dev/null
grep -F -- 'state dir' "$temp/calls" >/dev/null
grep -F -- "$SEED_MANIFEST" "$temp/output" >/dev/null

# A failed readiness check must not run the seed command.
: > "$temp/calls"
if TEST_READY_EXIT=7 bash "$repo/scripts/dev-seed.sh" > "$temp/output" 2>&1; then exit 1; fi
! grep -Fx -- run "$temp/calls" >/dev/null

# An unpublished frontend must not produce misleading links or seed anything.
: > "$temp/calls"
if TEST_BINDING='' bash "$repo/scripts/dev-seed.sh" > "$temp/output" 2>&1; then exit 1; fi
! grep -Fx -- run "$temp/calls" >/dev/null

# Failure propagates without erasing an existing resumable manifest.
printf 'saved progress\n' > "$SEED_MANIFEST"
if TEST_SEED_EXIT=9 bash "$repo/scripts/dev-seed.sh" > "$temp/output" 2>&1; then exit 1; fi
grep -Fx -- 'saved progress' "$SEED_MANIFEST" >/dev/null

if SEED_MANIFEST='' bash "$repo/scripts/dev-seed.sh" > "$temp/output" 2>&1; then exit 1; fi
echo 'dev-seed wrapper boundary checks passed'
