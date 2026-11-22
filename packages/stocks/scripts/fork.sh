#!/usr/bin/env bash
# Start a local fork of Base mainnet (chain 8453) on port 8720 with Base's Foundry build (base-anvil),
# which runs the B20 precompiles that Coinbase tokenized stocks live in (stock anvil cannot).
# Real Coinbase stocks, USDC, WETH, Aqua and Chainlink feeds; no real money moves.
# Usage: sh scripts/fork.sh            (foreground; Ctrl-C stops it)
#        FORK_BLOCK=60790000 sh scripts/fork.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
. "$ROOT/scripts/base-foundry.sh"
UPSTREAM="${BASE_RPC:-https://mainnet.base.org}"
PORT="${NOREN_BASE_FORK_PORT:-8720}"
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $PORT is already in use; stop that process or set NOREN_BASE_FORK_PORT (8720-8729)." >&2
  exit 1
fi
BLOCK="${FORK_BLOCK:-$(( $(cast block-number --rpc-url "$UPSTREAM") - 20 ))}"
mkdir -p "$ROOT/.fork"
echo "Forking Base mainnet at block $BLOCK on http://127.0.0.1:$PORT" >&2
exec "$BASE_ANVIL" --fork-url "$UPSTREAM" --fork-block-number "$BLOCK" --port "$PORT" \
  --retries 20 --fork-retry-backoff 1500 --compute-units-per-second 300 --silent
