#!/bin/zsh
# Daily @robotandpuppy run (launchd: ~/Library/LaunchAgents/com.robotandpuppy.daily.plist).
# Makes today's seek-and-find, posts it to Instagram, and posts every answer still owed (yesterday's, and any bonus puzzles) as Stories.
cd "$(dirname "$0")" || exit 1
PY=../.venv/bin/python
TODAY=$(date +%F)
mkdir -p out/logs
exec >> "out/logs/$TODAY.log" 2>&1
echo "=== $(date) ==="

notify() { osascript -e "display notification \"$1\" with title \"Robot & Puppy\"" >/dev/null 2>&1; }

ok=0
for try in 1 2 3; do
  if $PY seek.py --date "$TODAY"; then ok=1; break; fi
  echo "seek.py failed (try $try)"; sleep 120
done
if [ $ok = 0 ]; then notify "Today's image failed. See out/logs/$TODAY.log"; exit 1; fi

if $PY publish_ig.py --date "$TODAY" --go; then
  notify "Posted today's seek-and-find to Instagram."
else
  notify "Instagram post failed. See out/logs/$TODAY.log"; exit 1
fi
$PY publish_ig.py --answers-due --go || notify "Answer Story failed. See out/logs/$TODAY.log"
