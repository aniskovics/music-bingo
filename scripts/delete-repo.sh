#!/bin/bash
# Deletes the music-bingo repository from GitHub on/after 27 Dec 2026, keeping this folder as the only copy.
# Run daily by launchd (see scripts/install-expiry.sh). Safe to run any time: before the date it does nothing.
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO="aniskovics/music-bingo"
LABEL="com.music-bingo.delete-repo"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
exec >>"$DIR/scripts/delete-repo.log" 2>&1
echo "== $(date)"

[ "$(date +%Y%m%d)" -ge 20261227 ] || { echo "Not yet (runs from 27 Dec 2026)."; exit 0; }

finish() {
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null
  rm -f "$PLIST"
  echo "Removed the daily job."
}

if ! gh repo view "$REPO" >/dev/null 2>&1; then
  echo "Repository already gone (or GitHub unreachable: will check again tomorrow)."
  gh api user >/dev/null 2>&1 && finish
  exit 0
fi

cd "$DIR" || exit 1
git fetch origin || { echo "Could not reach GitHub, trying again tomorrow."; exit 1; }
if ! git merge-base --is-ancestor origin/main HEAD; then
  git pull --ff-only origin main || { echo "GitHub has changes this folder can't take automatically. NOT deleting."; exit 1; }
fi
git merge-base --is-ancestor origin/main HEAD || { echo "Local copy incomplete. NOT deleting."; exit 1; }

if gh repo delete "$REPO" --yes; then
  echo "Deleted $REPO from GitHub. Local copy kept in $DIR."
  osascript -e 'display notification "Deleted from GitHub. The local copy is kept." with title "Music bingo"' 2>/dev/null
  finish
else
  echo "Delete failed. Run once: gh auth refresh -h github.com -s delete_repo"
  osascript -e 'display notification "Could not delete music-bingo from GitHub: run gh auth refresh -s delete_repo" with title "Music bingo"' 2>/dev/null
  exit 1
fi
