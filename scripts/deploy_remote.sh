#!/usr/bin/env bash
# One-command typecheck, test, build, sync, OpenDeck restart, and health check for magpie-quota-sd on macOS.
#
# Usage:
#   scripts/deploy_remote.sh <ssh-host> [remote-home]
#   DEPLOY_HOST=<ssh-host> [REMOTE_HOME=/path] [REMOTE_PLUGIN_DIR=/path] [REMOTE_LOG_FILE=/path] scripts/deploy_remote.sh
#
# Environment variables:
#   DEPLOY_HOST        Target SSH host (required unless passed as $1)
#   REMOTE_HOME        Remote user home directory (defaults to $HOME on the remote host)
#   REMOTE_PLUGIN_DIR  Override full remote .sdPlugin directory path
#   REMOTE_LOG_FILE    Override full remote plugin log file path
#   WAIT_SECONDS       Seconds to wait before remote health check (default: 6)
set -euo pipefail

HOST="${1:-${DEPLOY_HOST:-}}"
if [[ -z "$HOST" ]]; then
	echo "Error: DEPLOY_HOST (or \$1 ssh-host) is required." >&2
	echo "Usage: $0 <ssh-host> [remote-home]" >&2
	exit 1
fi

REMOTE_HOME_ARG="${2:-${REMOTE_HOME:-}}"
WAIT_SECONDS="${WAIT_SECONDS:-6}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_NAME="dev.s2m.magpie-quota-sd.sdPlugin"
LOCAL_BIN_DIR="$REPO_ROOT/$PLUGIN_NAME/bin"

echo "==> [1/4] Typecheck, unit tests, and bundle build"
cd "$REPO_ROOT"
pnpm run typecheck
pnpm test
pnpm run build

if [[ ! -f "$LOCAL_BIN_DIR/plugin.js" ]]; then
	echo "Error: expected build artifact not found: $LOCAL_BIN_DIR/plugin.js" >&2
	exit 1
fi

echo "==> [2/4] Resolve remote paths and sync built plugin.js to $HOST"
if [[ -n "$REMOTE_HOME_ARG" ]]; then
	TARGET_HOME="$REMOTE_HOME_ARG"
else
	TARGET_HOME="$(ssh "$HOST" 'printf "%s" "$HOME"')"
fi
if [[ -z "$TARGET_HOME" ]]; then
	echo "Error: unable to determine remote home directory on $HOST." >&2
	exit 1
fi

REMOTE_PLUGIN="${REMOTE_PLUGIN_DIR:-$TARGET_HOME/Library/Application Support/opendeck/plugins/$PLUGIN_NAME}"
REMOTE_LOG="${REMOTE_LOG_FILE:-$TARGET_HOME/Library/Logs/opendeck/plugins/$PLUGIN_NAME.log}"
REMOTE_PLIST="${REMOTE_LAUNCH_AGENT:-$TARGET_HOME/Library/LaunchAgents/OpenDeck.plist}"

tar -C "$LOCAL_BIN_DIR" -cf - plugin.js THIRD_PARTY_NOTICES.txt package.json | \
	ssh "$HOST" "mkdir -p $(printf '%q' "$REMOTE_PLUGIN/bin") && tar -C $(printf '%q' "$REMOTE_PLUGIN/bin") -xf -"

echo "==> [3/4] Restart OpenDeck via launchctl on $HOST"
ssh "$HOST" "launchctl bootout gui/\$(id -u) $(printf '%q' "$REMOTE_PLIST") 2>/dev/null || true; sleep 1; launchctl bootstrap gui/\$(id -u) $(printf '%q' "$REMOTE_PLIST")"

echo "==> [4/4] Health check (wait ${WAIT_SECONDS}s)"
sleep "$WAIT_SECONDS"
ssh "$HOST" "set -euo pipefail
echo '--- Recent magpie-quota-sd Log ---'
tail -n 20 $(printf '%q' "$REMOTE_LOG") 2>/dev/null || true
echo '--- Process Check ---'
ps -axo pid,pcpu,pmem,etime,command | grep -E 'magpie-quota-sd|opendeck' | grep -v grep || true
"
echo "==> Deploy complete on $HOST!"
