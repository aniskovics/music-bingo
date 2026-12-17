#!/bin/bash
# Installs the daily deletion job (launchd, daily at 12:00 and at login) and a pre-push hook
# that records the last commit pushed from this folder. Run from the project folder.
set -eu
DIR="$(cd "$(dirname "$0")/.." && pwd)"
HOME_DIR="$HOME/Library/Application Support/music-bingo"
LABEL="com.music-bingo.delete-repo"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
mkdir -p "$HOME_DIR" "$HOME/Library/LaunchAgents"
cp "$DIR/scripts/delete-repo.sh" "$HOME_DIR/delete-repo.sh"
chmod +x "$HOME_DIR/delete-repo.sh"
git -C "$DIR" rev-parse origin/main > "$HOME_DIR/pushed-sha"

cat > "$DIR/.git/hooks/pre-push" <<'HOOK'
#!/bin/bash
# Records the commit pushed to main, so the expiry job knows the local folder has it.
while read -r local_ref local_sha remote_ref remote_sha; do
  [ "$remote_ref" = "refs/heads/main" ] && echo "$local_sha" > "$HOME/Library/Application Support/music-bingo/pushed-sha"
done
exit 0
HOOK
chmod +x "$DIR/.git/hooks/pre-push"

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$HOME_DIR/delete-repo.sh</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>12</integer><key>Minute</key><integer>0</integer></dict>
  <key>RunAtLoad</key><true/>
</dict></plist>
PL
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed: runs daily at 12:00 and at login, acts from 27 Dec 2026. Log: $HOME_DIR/delete-repo.log"
