#!/usr/bin/env bash
# One-command build, test, sync, OpenDeck restart, and log check for magpie-quota-sd on macOS.
set -euo pipefail

HOST="${1:-<target-host>}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_NAME="dev.s2m.magpie-quota-sd.sdPlugin"
LOCAL_BIN="$REPO_ROOT/$PLUGIN_NAME/bin/plugin.js"
REMOTE_PLUGIN="$HOME/Library/Application Support/opendeck/plugins/$PLUGIN_NAME"
REMOTE_LOG="$HOME/Library/Logs/opendeck/plugins/$PLUGIN_NAME.log"

echo "==> [1/4] Typecheck, AGY unit tests, and bundle build"
cd "$REPO_ROOT"
./node_modules/.bin/tsc --noEmit
node --input-type=module -e '
import fs from "node:fs";
import path from "node:path";
import { rollup } from "rollup";
import typescript from "@rollup/plugin-typescript";
import nodeResolve from "@rollup/plugin-node-resolve";
import commonjs from "@rollup/plugin-commonjs";
const outDir = path.resolve("node_modules/.cache/test");
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "agy.test.mjs");
const b = await rollup({
  input: "test/agy.test.ts",
  external: [/^node:/, "@elgato/streamdeck", "@elgato/utils"],
  plugins: [typescript({ tsconfig: "./tsconfig.json" }), nodeResolve({ browser: false, exportConditions: ["node"], preferBuiltins: true }), commonjs()],
});
await b.write({ file: outFile, format: "esm" });
await b.close();
'
(cd "$REPO_ROOT/node_modules/.cache/test" && node --test agy.test.mjs)
./node_modules/.bin/rollup -c

echo "==> [2/4] Sync built plugin.js to $HOST"
tar -C "$REPO_ROOT/$PLUGIN_NAME/bin" -cf - plugin.js | ssh "$HOST" "mkdir -p \"$REMOTE_PLUGIN/bin\" && tar -C \"$REMOTE_PLUGIN/bin\" -xf -"

echo "==> [3/4] Restart OpenDeck via launchctl on $HOST"
ssh "$HOST" "launchctl bootout gui/\$(id -u) ~/Library/LaunchAgents/OpenDeck.plist 2>/dev/null || true; sleep 1; launchctl bootstrap gui/\$(id -u) ~/Library/LaunchAgents/OpenDeck.plist"

echo "==> [4/4] Health check (wait 6s)"
sleep 6
ssh "$HOST" "set -euo pipefail
echo '--- Recent magpie-quota-sd Log ---'
tail -n 20 \"$REMOTE_LOG\" 2>/dev/null || true
echo '--- Process Check ---'
ps -axo pid,pcpu,pmem,etime,command | grep -E 'magpie-quota-sd|sd_plugin|opendeck' | grep -v grep
"
echo "==> Deploy complete on $HOST!"
