#!/bin/sh
# Updates ownroot to the latest release and restarts it. Devices, rules,
# lists, stats and sign-in settings live in Docker volumes and are kept.
#   scripts/update.sh
set -eu

cd "$(dirname "$0")/.."

if [ ! -d .git ]; then
    echo "This folder is not a git clone: download the new release and replace the files, keeping .env." >&2
    exit 1
fi

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
    echo "You changed files in this folder. Commit or stash them first (git stash), then run this again." >&2
    exit 1
fi

before="$(git describe --tags --always 2>/dev/null || true)"
git fetch --tags --quiet
latest="$(git tag --list 'v*' --sort=-v:refname | head -n 1)"

if [ -n "$latest" ]; then
    git -c advice.detachedHead=false checkout --quiet "$latest"
else
    git pull --ff-only --quiet
fi

after="$(git describe --tags --always)"
if [ "$before" = "$after" ]; then
    echo "Already up to date ($after)."
    exit 0
fi

echo "Updating ownroot: $before -> $after"
# Build first: if it fails, go back to the version that was running.
if ! docker compose build; then
    echo "The new version failed to build. Going back to $before; ownroot keeps running." >&2
    git -c advice.detachedHead=false checkout --quiet "$before"
    exit 1
fi
docker compose up -d
docker image prune -f >/dev/null 2>&1 || true
echo "Done. ownroot $after is running."
