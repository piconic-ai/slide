#!/usr/bin/env bash
# Puts the runner's first package mirror last when it is slow.
#
# `playwright install --with-deps` takes fonts and libraries from the Ubuntu
# mirrors in this list. apt goes on to the next one only when a mirror fails,
# not when it is slow: one at 40-400 kB/s held a job for up to 11 minutes.
# In the installs looked at, the slow ones were slow from the first file on, so
# one file of 1.9 MB tells: it takes under a second, or more than four.
set -euo pipefail

list=${1:-/etc/apt/apt-mirrors.txt}
if [ ! -f "$list" ]; then
  echo "No list of mirrors at $list; nothing to choose from."
  exit 0
fi

codename=${CODENAME:-$(. /etc/os-release && echo "$VERSION_CODENAME")}
mirror=$(awk '$2 == "priority:1" { print $1; exit }' "$list")
if [ -z "$mirror" ]; then
  echo "No first mirror in $list; left as it is."
elif curl -sfL --max-time 3 -o /dev/null \
  "${mirror}dists/$codename/main/binary-amd64/Packages.gz"; then
  echo "$mirror is fast enough."
else
  # Last, not gone: apt still has it when the others fail.
  sudo sed -i.bak 's/priority:1[[:space:]]*$/priority:9/' "$list"
  echo "::notice::$mirror is slow; the other mirrors go first."
fi
