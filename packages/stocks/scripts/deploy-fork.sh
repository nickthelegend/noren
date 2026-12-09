#!/usr/bin/env bash
# Deploy Noren to the local Base mainnet fork (port 8720) and seed demo balances.
# Uses Anvil's published dev keys, which are only acceptable on a disposable local fork.
# Prints the addresses and writes packages/stocks/.fork/deployment.json (NOREN_DEPLOYMENT_OUT to write elsewhere).
# NOREN_DEMO=0 (the mainnet dry run, scripts/deploy-all.ts) skips the demo customer's balances and the demo merchant;
# the contracts, the lender pool and the Aqua maker are deployed and seeded either way.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${NOREN_BASE_FORK_PORT:-8720}"
RPC="http://127.0.0.1:$PORT"
case "$RPC" in http://127.0.0.1:*) ;; *) echo "Refusing: deploy-fork only targets a local fork" >&2; exit 1;; esac
[ "$(cast chain-id --rpc-url "$RPC" 2>/dev/null)" = 8453 ] || { echo "Start the Base fork first: sh scripts/fork.sh" >&2; exit 1; }
. "$ROOT/scripts/base-foundry.sh"

# Anvil dev accounts (public test mnemonic): #0 owner/LP, #1 demo customer, #2 demo merchant,
# #3 Aqua maker (a merchant with idle USDC), #4 liquidation keeper,
# #7 stand-in World ID attester when NOREN_WORLD_ATTESTER_KEY is not configured,
# #8 stand-in CRE forwarder on the fork, #9 underwriter signer on the fork.
OWNER=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
OWNER_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
CUSTOMER=0x70997970C51812dc3A010C7d01b50e0d17dc79C8
MERCHANT=0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
MAKER=0x90F79bf6EB2c4f870365E785982E1f101E93b906
MAKER_KEY=0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6
KEEPER=0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65
FORWARDER="${NOREN_BASE_FORWARDER:-0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f}"
UNDERWRITER="${NOREN_BASE_UNDERWRITER:-0xa0Ee7A142d267C1f36714E4a8F75612F20a79720}"
# World ID attester (NorenReputation.worldIdSigner): the address of NOREN_WORLD_ATTESTER_KEY, from the
# environment or the main checkout's gitignored .env (the key itself is never printed). Without one,
# Anvil's published #7 stands in on the fork.
WORLD_ID_SIGNER="${NOREN_BASE_WORLD_ID_SIGNER:-}"
if [ -z "$WORLD_ID_SIGNER" ]; then
  ENV_FILE="${NOREN_ENV_FILE:-$(cd "$ROOT" && cd "$(git rev-parse --git-common-dir)/.." 2>/dev/null && pwd)/.env}"
  ATTESTER_KEY="${NOREN_WORLD_ATTESTER_KEY:-}"
  if [ -z "$ATTESTER_KEY" ] && [ -f "$ENV_FILE" ]; then ATTESTER_KEY=$(sed -nE 's/^NOREN_WORLD_ATTESTER_KEY=(0x[0-9a-fA-F]{64})[[:space:]]*$/\1/p' "$ENV_FILE" | tail -1); fi
  [ -n "$ATTESTER_KEY" ] && WORLD_ID_SIGNER=$(cast wallet address "$ATTESTER_KEY" 2>/dev/null || true)
  unset ATTESTER_KEY
  WORLD_ID_SIGNER="${WORLD_ID_SIGNER:-0x14dC79964da2C08b23698B3D3cc7Ca32193d9955}"
fi
INTERVAL="${NOREN_BASE_INSTALLMENT_INTERVAL:-1209600}"
GRACE="${NOREN_BASE_GRACE:-259200}"
# Real Base mainnet holders, impersonated on the fork only: the Uniswap v4 PoolManager (USDC) and a contract that
# holds hundreds of each Coinbase stock. Stocks are B20 tokens with 8 decimals.
POOL_MANAGER=0x498581fF718922c3f8e6A244956aF099B2652b2b
STOCK_HOLDER=0x51C72848c68a965f66FA7a88855F9f7784502a7F
USDC=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913
WETH=0x4200000000000000000000000000000000000006
NVDA=0xb20000000000000000000078ee7ce2fE4908108C
TSLA=0xb2000000000000000000001e800a7f5189430cD0
AAPL=0xb200000000000000000000C2e324d24d7eEcd1fb

# On Base mainnet every Anvil dev account (public keys) carries a third party's EIP-7702 delegation (0xef0100 ||
# 0x8a67b5020ee254ef48e3b6a04927f39baf7e408a, Nov 22 2026). Clear it on the fork so the accounts behave as plain EOAs
# (USDC's permit would otherwise check ERC-1271 on the delegate). Fork-only state, like the gas below.
for i in 0 1 2 3 4 5 6 7 8 9; do
  cast rpc --rpc-url "$RPC" anvil_setCode "$(cast wallet address --mnemonic 'test test test test test test test test test test test junk' --mnemonic-index $i)" 0x >/dev/null
done
for a in "$OWNER" "$CUSTOMER" "$MERCHANT" "$MAKER" "$KEEPER" "$FORWARDER" "$UNDERWRITER" "$WORLD_ID_SIGNER"; do
  cast rpc --rpc-url "$RPC" anvil_setBalance "$a" 0x56BC75E2D63100000 >/dev/null # 100 ETH (fork gas only)
done

mkdir -p "$ROOT/.fork"
(cd "$ROOT/../aqua/swapvm-ext" && forge build >/dev/null 2>"$ROOT/.fork/swapvm-build.log") || { echo "Setup required: pnpm install, then forge build in packages/aqua/swapvm-ext" >&2; exit 1; }
cd "$ROOT/contracts"
OUT="$(NOREN_BASE_OWNER=$OWNER NOREN_BASE_UNDERWRITER=$UNDERWRITER NOREN_BASE_FORWARDER=$FORWARDER NOREN_BASE_WORLD_ID_SIGNER=$WORLD_ID_SIGNER \
  NOREN_BASE_INSTALLMENT_INTERVAL=$INTERVAL NOREN_BASE_GRACE=$GRACE \
  "$BASE_FORGE" script script/Deploy.s.sol:Deploy --rpc-url "$RPC" --broadcast --slow --private-key "$OWNER_KEY" 2>&1)" || { echo "$OUT" >&2; exit 1; }
pick() { sed -nE "s/.*$1[[:space:]]+(0x[[:xdigit:]]{40}).*/\1/p" <<<"$OUT" | tail -1; }
ORACLE=$(pick NOREN_BASE_ORACLE); VAULT=$(pick NOREN_BASE_VAULT); GATEWAY=$(pick NOREN_BASE_GATEWAY); CREDIT=$(pick NOREN_BASE_CREDIT)
ROUTER=$(pick NOREN_BASE_SWAPVM_ROUTER); LIQUIDITY=$(pick NOREN_BASE_LIQUIDITY); DUTCH=$(pick NOREN_BASE_DUTCH_AUCTION)
REPUTATION=$(pick NOREN_BASE_REPUTATION); BORROW=$(pick NOREN_BASE_BORROW); CREDIT_LENS=$(pick NOREN_BASE_CREDIT_LENS); PROTECT=$(pick NOREN_BASE_PROTECT); GIFTS=$(pick NOREN_BASE_GIFTS); POTS=$(pick NOREN_BASE_POTS); UMA_ARBITER=$(pick NOREN_BASE_UMA_ARBITER)
DEPOSIT_VAULTS=$(sed -nE 's/.*NOREN_BASE_DEPOSIT_VAULT[[:space:]]+(0x[[:xdigit:]]{40})[[:space:]]+(0x[[:xdigit:]]{40}).*/{"asset":"\1","vault":"\2"}/p' <<<"$OUT" | paste -sd, - | sed 's/^/[/;s/$/]/')
[ -n "$BORROW" ] && [ -n "$REPUTATION" ] || { echo "$OUT" >&2; exit 1; }
[ -n "$CREDIT" ] && [ -n "$LIQUIDITY" ] || { echo "$OUT" >&2; exit 1; }
DEPLOY_BLOCK=$(cast block-number --rpc-url "$RPC")

# Seed from real holders by impersonation on the fork.
for H in "$POOL_MANAGER" "$STOCK_HOLDER"; do
  cast rpc --rpc-url "$RPC" anvil_impersonateAccount "$H" >/dev/null
  cast rpc --rpc-url "$RPC" anvil_setBalance "$H" 0x56BC75E2D63100000 >/dev/null
done
send_from() { cast send --rpc-url "$RPC" --unlocked --from "$1" "$2" 'transfer(address,uint256)' "$3" "$4" --json | jq -r .transactionHash; }
TX_LP_FUND=$(send_from $POOL_MANAGER $USDC $OWNER 250000000000)
TX_CUST_USDC=""; TX_CUST_NVDA=""; TX_CUST_TSLA=""; TX_CUST_AAPL=""
if [ "${NOREN_DEMO:-1}" = 1 ]; then
TX_CUST_USDC=$(send_from $POOL_MANAGER $USDC $CUSTOMER 5000000000)
TX_CUST_NVDA=$(send_from $STOCK_HOLDER $NVDA $CUSTOMER 2000000000)
TX_CUST_TSLA=$(send_from $STOCK_HOLDER $TSLA $CUSTOMER 1000000000)
TX_CUST_AAPL=$(send_from $STOCK_HOLDER $AAPL $CUSTOMER 1000000000)
# The other Coinbase stocks with Chainlink feeds (GOOGL, META, MSFT, AMZN, MSTR), 10 each for the demo customer.
for T in 0xb2000000000000000000002D0BA3164cc74f58B7 0xb2000000000000000000008bC8786B856E61707C 0xB200000000000000000000Ab99cFa739E253872B 0xb200000000000000000000d9192b6B456483C2E8 0xb2000000000000000000004884b426556b92883d; do
  send_from $STOCK_HOLDER $T $CUSTOMER 1000000000 >/dev/null
done
fi
TX_MAKER_USDC=$(send_from $POOL_MANAGER $USDC $MAKER 100000000000)
# Optional stock inventory for the maker (NOREN_AQUA_MAKER_STOCK, 8 decimals per stock strategy): NVDAc from the real
# holder, so stock gifts and Santa picks are delivered as stock from day one. Default 0: the maker starts with USDC only.
if [ "${NOREN_AQUA_MAKER_STOCK:-0}" != 0 ]; then send_from $STOCK_HOLDER $NVDA $MAKER "$NOREN_AQUA_MAKER_STOCK" >/dev/null; fi
for H in "$POOL_MANAGER" "$STOCK_HOLDER"; do cast rpc --rpc-url "$RPC" anvil_stopImpersonatingAccount "$H" >/dev/null; done
cast send --rpc-url "$RPC" --private-key "$OWNER_KEY" $USDC 'approve(address,uint256)' "$VAULT" 250000000000 >/dev/null
TX_LP_DEPOSIT=$(cast send --rpc-url "$RPC" --private-key "$OWNER_KEY" "$VAULT" 'deposit(uint256,address)' 250000000000 "$OWNER" --json | jq -r .transactionHash)

# Aqua maker: ships NorenOraclePeg strategies for NVDA, TSLA, AAPL, MSTR, MSFT, AMZN, GOOGL, META and WETH (10,000 USDC each) and registers them.
STRATEGIES="[]"
if [ "${NOREN_AQUA_SEED_MAKERS:-1}" = 1 ]; then
  SEED="$(NOREN_BASE_LIQUIDITY=$LIQUIDITY "$BASE_FORGE" script script/SeedMakers.s.sol:SeedMakers --rpc-url "$RPC" --broadcast --slow --private-key "$MAKER_KEY" 2>&1)" || { echo "$SEED" >&2; exit 1; }
  STRATEGIES=$(sed -nE 's/.*NOREN_AQUA_STRATEGY[[:space:]]+(0x[[:xdigit:]]{40})[[:space:]]+(0x[[:xdigit:]]{64}).*/{"asset":"\1","strategyHash":"\2"}/p' <<<"$SEED" | paste -sd, - | sed 's/^/[/;s/$/]/')
fi

# Buyer protection demo (fork only): the demo merchant (Anvil #2) takes protected payments in bond mode with a
# 7-day window, a 10% penalty on lost disputes and Anvil #6 as its named arbiter, and stakes a 1,000 USDC bond.
ARBITER=0x976EA74026E726554dB657fA54763abd0C3a0aa9
TX_PROTECT_BOND=""
if [ "${NOREN_DEMO:-1}" = 1 ]; then
cast rpc --rpc-url "$RPC" anvil_impersonateAccount "$MERCHANT" >/dev/null
cast send --rpc-url "$RPC" --unlocked --from "$MERCHANT" "$PROTECT" 'setTerms(address,uint64,uint16,bool)' "$ARBITER" 604800 1000 true >/dev/null
cast rpc --rpc-url "$RPC" anvil_impersonateAccount "$POOL_MANAGER" >/dev/null
send_from $POOL_MANAGER $USDC $MERCHANT 1000000000 >/dev/null
cast rpc --rpc-url "$RPC" anvil_stopImpersonatingAccount "$POOL_MANAGER" >/dev/null
cast send --rpc-url "$RPC" --unlocked --from "$MERCHANT" $USDC 'approve(address,uint256)' "$PROTECT" 1000000000 >/dev/null
TX_PROTECT_BOND=$(cast send --rpc-url "$RPC" --unlocked --from "$MERCHANT" "$PROTECT" 'stakeBond(address,uint256)' $USDC 1000000000 --json | jq -r .transactionHash)
cast rpc --rpc-url "$RPC" anvil_stopImpersonatingAccount "$MERCHANT" >/dev/null
fi

OUT_FILE="${NOREN_DEPLOYMENT_OUT:-$ROOT/.fork/deployment.json}"
mkdir -p "$(dirname "$OUT_FILE")"
cat >"$OUT_FILE" <<JSON
{
  "network": "base-mainnet-fork",
  "chainId": 8453,
  "rpcUrl": "$RPC",
  "deployBlock": $DEPLOY_BLOCK,
  "oracle": "$ORACLE",
  "vault": "$VAULT",
  "gateway": "$GATEWAY",
  "credit": "$CREDIT",
  "liquidity": "$LIQUIDITY",
  "dutchAuction": "$DUTCH",
  "reputation": "$REPUTATION",
  "borrow": "$BORROW",
  "creditLens": "$CREDIT_LENS",
  "protect": "$PROTECT",
  "gifts": "$GIFTS",
  "pots": "$POTS",
  "umaArbiter": "$UMA_ARBITER",
  "protectDemo": {"merchant": "$MERCHANT", "arbiter": "$ARBITER", "windowSeconds": 604800, "penaltyBps": 1000, "bondUsdc": 1000000000, "bondTx": "$TX_PROTECT_BOND"},
  "depositVaults": $DEPOSIT_VAULTS,
  "worldIdSigner": "$WORLD_ID_SIGNER",
  "swapRouter": "$ROUTER",
  "aqua": "0x1111113CCf1426A8E30e2bfF5E005d929bF6a90a",
  "officialSwapRouter": "0x111111338c5091E8440b67B168bAe16a668AC0De",
  "demoMaker": "$MAKER",
  "demoKeeper": "$KEEPER",
  "makerStrategies": $STRATEGIES,
  "usdc": "$USDC",
  "weth": "$WETH",
  "owner": "$OWNER",
  "underwriter": "$UNDERWRITER",
  "forwarder": "$FORWARDER",
  "demoCustomer": "$CUSTOMER",
  "demoMerchant": "$MERCHANT",
  "installmentInterval": $INTERVAL,
  "gracePeriod": $GRACE,
  "seedTxs": {"lpFund": "$TX_LP_FUND", "lpDeposit": "$TX_LP_DEPOSIT", "customerUsdc": "$TX_CUST_USDC", "customerNvda": "$TX_CUST_NVDA", "customerTsla": "$TX_CUST_TSLA", "customerAapl": "$TX_CUST_AAPL", "makerUsdc": "$TX_MAKER_USDC"}
}
JSON
cat "$OUT_FILE"
