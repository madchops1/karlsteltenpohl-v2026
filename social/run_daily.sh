#!/bin/zsh
# Daily entry point for launchd: loads keys from secrets/env, makes today's
# short and publishes it. Targets come from PUBLISH (default: --youtube).
set -euo pipefail
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/bin:/bin:$PATH"
[[ -f secrets/env ]] && set -a && source secrets/env && set +a
mkdir -p out/logs
exec .venv/bin/python daily.py ${=PUBLISH:---youtube} >> "out/logs/$(date +%F).log" 2>&1
