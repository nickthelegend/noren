#!/usr/bin/env bash
# Run the Foundry suite against a FRESH fork of Base mainnet (base-anvil) on port 8723.
# Tests run with base-forge so the B20 stock precompiles exist in the test EVM too.
# Extra args go to forge test (e.g. --match-contract NorenCredit -vvv).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${NOREN_BASE_TEST_PORT:-8723}"
. "$ROOT/scripts/base-foundry.sh"
RPC="http://127.0.0.1:$PORT"
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then echo "Port $PORT is busy; stop it first" >&2; exit 1; fi
mkdir -p "$ROOT/.fork"
NOREN_BASE_FORK_PORT=$PORT sh "$ROOT/scripts/fork.sh" >"$ROOT/.fork/test-anvil.log" 2>&1 &
ANVIL_PID=$!
cleanup() { pkill -P "$ANVIL_PID" 2>/dev/null || true; kill "$ANVIL_PID" 2>/dev/null || true; wait "$ANVIL_PID" 2>/dev/null || true; }
trap cleanup EXIT
for _ in $(seq 1 60); do cast chain-id --rpc-url "$RPC" >/dev/null 2>&1 && break; sleep 1; done
[ "$(cast chain-id --rpc-url "$RPC")" = 8453 ] || { echo "Fork did not start; see .fork/test-anvil.log" >&2; exit 1; }
# The modified SwapVM router is deployed from its build artifact (packages/aqua/swapvm-ext).
(cd "$ROOT/../aqua/swapvm-ext" && forge build >/dev/null 2>"$ROOT/.fork/swapvm-build.log") || { echo "Setup required: pnpm install (1inch SwapVM sources), then forge build in packages/aqua/swapvm-ext" >&2; exit 1; }
cd "$ROOT/contracts"
"$BASE_FORGE" test --fork-url "$RPC" "$@"
