#!/bin/bash
# Deletes the music-bingo repository from GitHub on/after 27 Dec 2026. The project folder is the only copy kept.
# Installed by scripts/install-expiry.sh into ~/Library/Application Support/music-bingo and run daily by launchd.
# It never reads the project folder (macOS blocks background jobs from Downloads). Instead it compares
# GitHub's latest commit with the commit last pushed from the folder (recorded by a pre-push hook),
# and refuses to delete if GitHub has anything the folder does not.
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
HOME_DIR="$HOME/Library/Application Support/music-bingo"
REPO="aniskovics/music-bingo"
LABEL="com.music-bingo.delete-repo"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
exec >>"$HOME_DIR/delete-repo.log" 2>&1
echo "== $(date)"

notify() { osascript -e "display notification \"$1\" with title \"Music bingo\"" 2>/dev/null; }
finish() { rm -f "$PLIST"; echo "Removing the daily job."; launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null; }

[ "$(date +%Y%m%d)" -ge 20261227 ] || { echo "Not yet (acts from 27 Dec 2026)."; exit 0; }

gh api user >/dev/null 2>&1 || { echo "GitHub unreachable or not logged in; trying again tomorrow."; exit 1; }
if ! gh repo view "$REPO" >/dev/null 2>&1; then echo "Repository already gone."; finish; exit 0; fi

remote=$(gh api "repos/$REPO/commits/main" --jq .sha 2>/dev/null)
local_sha=$(cat "$HOME_DIR/pushed-sha" 2>/dev/null)
if [ -z "$remote" ] || [ "$remote" != "$local_sha" ]; then
  echo "GitHub main ($remote) is not the last commit pushed from the project folder ($local_sha). NOT deleting."
  notify "Not deleted: GitHub has changes the local folder may not have. Pull them, then push."
  exit 1
fi

if gh repo delete "$REPO" --yes; then
  echo "Deleted $REPO from GitHub. The project folder is the only copy."
  notify "music-bingo deleted from GitHub. The local copy is kept."
  finish
else
  echo "Delete failed. Run once in Terminal: gh auth refresh -h github.com -s delete_repo"
  notify "Could not delete music-bingo from GitHub. Run: gh auth refresh -h github.com -s delete_repo"
  exit 1
fi
