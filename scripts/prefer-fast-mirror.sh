#!/usr/bin/env bash
# Fetches what a browser needs from Ubuntu, and puts the runner's first package
# mirror last when that takes too long.
#
#   scripts/prefer-fast-mirror.sh chromium
#
# `playwright install --with-deps` takes fonts and libraries from the mirrors in
# this list. apt goes on to the next one only when a mirror fails, not when it
# is slow: one at 40-400 kB/s held a job for up to 11 minutes. It may turn slow
# at any time (17 MB/s for the lists, 120 kB/s for the packages a second later),
# so the fetching itself has the limit. Nothing is installed here, so nothing is
# left half installed; what was fetched is there for the install that follows.
set -euo pipefail

browser=$1
list=${2:-/etc/apt/apt-mirrors.txt}
seconds=40 # 0 to 30 on a mirror that is well, up to 140 MB for WebKit

if ! grep -qs 'priority:1[[:space:]]*$' "$list"; then
  echo "No first mirror in $list; nothing to choose from."
  exit 0
fi

# It ends with 1 when it names packages, each on a line of its own.
missing=$(pnpm exec playwright install-deps --dry-run "$browser" 2>&1 || true)
packages=$(sed -nE 's/^  ([a-z0-9][a-z0-9.+-]*)$/\1/p' <<< "$missing")
if [ -z "$packages" ]; then
  echo "Playwright names no package to fetch for $browser:"
  echo "$missing"
  exit 0
fi

# shellcheck disable=SC2086 # one word for each package
if sudo timeout --kill-after=5 "$seconds" sh -c \
  'apt-get update -qq && apt-get install -qq -y --no-install-recommends --download-only "$@"' \
  fetch $packages; then
  echo "The packages for $browser were fetched in time."
else
  # Last, not gone: apt still has it when the others fail.
  sudo sed -i.bak 's/priority:1[[:space:]]*$/priority:9/' "$list"
  echo "::notice::The first package mirror did not finish in $seconds seconds; the others go first."
fi
