#!/bin/sh
# Runs the Playwright end-to-end tests against a fresh, throwaway stack.
#   scripts/e2e.sh                 every test
#   scripts/e2e.sh e2e/rules.spec.ts --headed
# Never touches your dev stack or production: own project name, own volumes, port 3100.
# Videos and traces land in e2e-results/ (gitignored).
set -eu

cd "$(dirname "$0")/.."

# An empty env file so the stack never reads your .env; compose.yaml requires a session password.
export NUXT_SESSION_PASSWORD=e2e-session-password-not-a-secret-0123456789abcdef
compose() {
    docker compose -p ownroot-e2e --env-file /dev/null -f compose.yaml -f compose.e2e.yaml "$@"
}

compose down -v --remove-orphans >/dev/null 2>&1 || true
compose up -d --build --wait

status=0
npx playwright test "$@" || status=$?

if [ "${E2E_KEEP:-}" = 1 ]; then
    echo "Stack kept (E2E_KEEP=1): http://127.0.0.1:3100. Stop it with: docker compose -p ownroot-e2e down -v"
else
    compose down -v --remove-orphans >/dev/null
fi
exit "$status"
