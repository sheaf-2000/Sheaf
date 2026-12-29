#!/usr/bin/env bash
# Full local check: fresh chain, deploy, one agent pass, then the chain test and the browser test.
#   bash test/run-local.sh            (needs anvil + forge on PATH, and Chrome for the browser test)
set -euo pipefail
cd "$(dirname "$0")/.."
KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   # anvil's public test key #0
ANVIL=${ANVIL:-anvil}; FORGE=${FORGE:-forge}

$ANVIL --silent & A=$!
node test/serve.mjs & W=$!
trap 'kill $A $W 2>/dev/null || true' EXIT
sleep 2

$FORGE script script/Deploy.s.sol --rpc-url http://127.0.0.1:8545 --private-key $KEY --broadcast ${FORGE_FLAGS:-} | grep -E "Wrote|ONCHAIN"
PRIVATE_KEY=$KEY CHAIN_ID=31337 PRICE_SOURCE=sim node agent/agent.js --once | cut -c1-80
node test/activity.mjs
node test/smoke.mjs
node test/mcp.mjs
node test/browser.mjs
