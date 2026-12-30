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
# so the fetching itself has the limit. It is the install Playwright would do,
# told to download only: the packages are the same, and none is half installed.
# The install that follows takes what is here already.
set -euo pipefail

browser=$1
list=${2:-/etc/apt/apt-mirrors.txt}
seconds=40 # 8 to 30 on a mirror that is well, up to 140 MB for WebKit

if ! grep -qs 'priority:1[[:space:]]*$' "$list"; then
  echo "No first mirror in $list; nothing to choose from."
  exit 0
fi

only=$(mktemp)
trap 'rm -f "$only"' EXIT
echo 'APT::Get::Download-Only "true";' > "$only"

# As root as a whole, so that the limit reaches apt as well.
if sudo env "APT_CONFIG=$only" timeout --kill-after=5 "$seconds" \
  "$(command -v node)" node_modules/playwright/cli.js install-deps "$browser"; then
  echo "The packages for $browser were fetched in time."
else
  # Last, not gone: apt still has it when the others fail.
  sudo sed -i.bak 's/priority:1[[:space:]]*$/priority:9/' "$list"
  echo "::notice::The packages for $browser did not come in $seconds seconds; the first mirror goes last."
fi
