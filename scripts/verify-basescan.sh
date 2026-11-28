#!/usr/bin/env bash
# Verifies Noren's Base mainnet contracts on Basescan from docs/proof/mainnet.json (written by pnpm deploy:mainnet).
# Constructor arguments are read from each contract's creation transaction (--guess-constructor-args).
# Needs ETHERSCAN_API_KEY (an Etherscan v2 key; never printed). Run after the deploy: sh scripts/verify-basescan.sh
# Not run yet: nothing is on mainnet. Copyright (c) 2026 Nivesh Gajengi. MIT License.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROOF="$ROOT/docs/proof/mainnet.json"
[ -f "$PROOF" ] || { echo "Setup required: docs/proof/mainnet.json (run the mainnet deploy first)" >&2; exit 1; }
[ -n "${ETHERSCAN_API_KEY:-}" ] || { echo "Setup required: ETHERSCAN_API_KEY" >&2; exit 1; }
. "$ROOT/packages/stocks/scripts/base-foundry.sh"
RPC="${NOREN_BASE_MAINNET_RPC:-https://mainnet.base.org}"
verify() { # <project dir> <address> <src path:Name>
  ( cd "$1" && "$BASE_FORGE" verify-contract --chain base --rpc-url "$RPC" --guess-constructor-args --watch "$2" "$3" ) \
    && echo "verified $3 at $2" || echo "FAILED $3 at $2" >&2
}
addr() { jq -r --arg n "$1" '.contracts[$n] // empty' "$PROOF"; }
STOCKS="$ROOT/packages/stocks/contracts"
for n in NorenAssetOracle NorenVault NorenGateway NorenCredit NorenLiquidity NorenDutchAuction NorenReputation NorenBorrow NorenCreditLens NorenProtect NorenUmaArbiter NorenGifts; do
  a=$(addr "$n"); [ -n "$a" ] && verify "$STOCKS" "$a" "src/$n.sol:$n"
done
a=$(addr NorenPotFactory); [ -n "$a" ] && verify "$STOCKS" "$a" "src/NorenPot.sol:NorenPotFactory"
a=$(addr NorenCheckout); [ -n "$a" ] && verify "$ROOT/packages/contracts" "$a" "src/NorenCheckout.sol:NorenCheckout"
a=$(addr NorenCreditLine); [ -n "$a" ] && verify "$ROOT/packages/credit-line" "$a" "src/NorenCreditLine.sol:NorenCreditLine"
echo "Privacy pool, verifiers, the SwapVM router and the Earn vaults: verify by hand on Basescan if needed (see docs/MAINNET.md)."
