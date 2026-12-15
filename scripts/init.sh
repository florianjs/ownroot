#!/bin/sh
# Creates .env with fresh secrets.
#   scripts/init.sh public dns.example.com   VPS with a domain name
#   scripts/init.sh lan                      NAS or Raspberry Pi at home
#   scripts/init.sh dev                      local development
set -eu

cd "$(dirname "$0")/.."

usage() {
    sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
}

secret() {
    # 32 random bytes as hex: shell-safe, .env-safe.
    od -An -N32 -tx1 /dev/urandom | tr -d ' \n'
}

mode="${1:-}"
domain="${2:-}"

case "$mode" in
    public)
        [ -n "$domain" ] || usage
        overlay=compose.public.yaml
        ;;
    lan)
        overlay=compose.lan.yaml
        ;;
    dev)
        overlay=compose.dev.yaml
        domain="${domain:-dns.example.test}"
        ;;
    *)
        usage
        ;;
esac

if [ -e .env ]; then
    echo ".env already exists. Delete it first if you want new secrets." >&2
    exit 1
fi

[ "$mode" = lan ] && app_mode=lan || app_mode=public
# 12 hex characters as XXXX-XXXX-XXXX: unlocks the setup wizard once.
setup_code="$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n' | tr 'a-f' 'A-F' | sed 's/\(....\)\(....\)\(....\)/\1-\2-\3/')"

umask 077
cat > .env <<ENV
COMPOSE_FILE=compose.yaml:$overlay
NUXT_MODE=$app_mode
NUXT_DOMAIN=$domain
NUXT_ADMIN_PASSWORD=
NUXT_SESSION_PASSWORD=$(secret)
NUXT_API_KEY=
NUXT_SETUP_CODE=$setup_code
ENV

echo "Created .env ($mode mode)."
case "$mode" in
    public) url="https://$domain" ;;
    lan) url="http://<this machine's IP>:3000" ;;
    dev) url="http://localhost:3000" ;;
esac

echo "Start with: docker compose up -d --build"
echo "Then open this link to set up sign-in (it works once):"
echo "  $url/setup#code=$setup_code"
