#!/usr/bin/env bash
# Explicit development seeding after `make up` has waited for Compose health.
# No secrets are printed; the seeder stores them in its private local manifest.
set -euo pipefail

manifest=${SEED_MANIFEST-.dev-seed.json}
if [[ -z "$manifest" || "$manifest" == */ || "$manifest" == *$'\n'* || "$manifest" == *$'\r'* ]]; then
	echo "SEED_MANIFEST must name a local file." >&2
	exit 1
fi
manifest_name=$(basename -- "$manifest")
if [[ "$manifest_name" == . || "$manifest_name" == .. ]]; then
	echo "SEED_MANIFEST must name a local file, not a directory." >&2
	exit 1
fi
manifest_parent=$(dirname -- "$manifest")
mkdir -p -- "$manifest_parent"
manifest_parent=$(cd -- "$manifest_parent" && pwd -P)
if command -v cygpath >/dev/null 2>&1; then
	# Native Docker Compose needs a Windows bind source, while the CLI manifest
	# path below must remain a Linux container path under Git Bash.
	manifest_parent=$(cygpath -w "$manifest_parent")
fi
export SEED_MANIFEST_DIR="$manifest_parent"
export MSYS_NO_PATHCONV=1

compose=(docker compose)
"${compose[@]}" exec -T backend wget -q -O /dev/null http://127.0.0.1:8080/api/health/ready
binding=$("${compose[@]}" port frontend 8080 | head -n1)
frontend_port=${binding##*:}
if [[ ! "$frontend_port" =~ ^[0-9]+$ ]]; then
	echo "Cannot find the running frontend's published port; run make up first." >&2
	exit 1
fi

# Preserve explicit COMPOSE_FILE overrides (for example an isolated test stack),
# along with Compose's usual project-name and .env handling.
separator=${COMPOSE_PATH_SEPARATOR-}
if [[ -z "$separator" ]]; then
	case $(uname -s) in MINGW*|MSYS*|CYGWIN*) separator=';' ;; *) separator=':' ;; esac
fi
if [[ -n "${COMPOSE_FILE-}" ]]; then
	IFS="$separator" read -r -a compose_files <<< "$COMPOSE_FILE"
else
	compose_files=(compose.yaml)
fi
seed_compose=(docker compose)
for compose_file in "${compose_files[@]}"; do
	seed_compose+=(-f "$compose_file")
done
seed_compose+=(-f compose.seed.yaml --profile dev-tools)

"${seed_compose[@]}" run --rm --build --no-deps --user "$(id -u):$(id -g)" seed \
	--api-url http://backend:8080 \
	--web-url "http://localhost:$frontend_port" \
	--manifest "/seed-state/$manifest_name"
printf '\nLocal seed credentials and resumable progress: %s\n' "$manifest"
