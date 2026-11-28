#!/usr/bin/env bash
# Nick runs this once: makes a fresh Base deployer key, stores it in the gitignored .env.base-deployer (mode 600) and
# prints only its address, the one address to fund (docs/MAINNET.md). It never prints the key and never overwrites one.
# Copyright (c) 2026 Nivesh Gajengi. MIT License.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
F="$ROOT/.env.base-deployer"
if [ -f "$F" ] && grep -q '^NOREN_DEPLOYER_KEY=0x' "$F"; then
  echo "A deployer key already exists in .env.base-deployer. Its address:"
  cast wallet address --private-key "$(grep '^NOREN_DEPLOYER_KEY=' "$F" | cut -d= -f2)"
  exit 0
fi
umask 077
OUT="$(cast wallet new --json)"
KEY="$(printf %s "$OUT" | jq -r '.[0].private_key')"
ADDR="$(printf %s "$OUT" | jq -r '.[0].address')"
{
  echo "# Base mainnet deployer (scripts/new-base-deployer.sh, $(date -u +%FT%TZ)). Never commit, never print."
  echo "NOREN_DEPLOYER_KEY=$KEY"
  echo "NOREN_BASE_UNDERWRITER="
  echo "NOREN_BASE_FORWARDER="
  echo "NOREN_BASE_WORLD_ID_SIGNER="
  echo "NOREN_BASE_SWEEP_TO="
} > "$F"
chmod 600 "$F"
unset KEY OUT
echo "Fund this address on Base with the amount in docs/MAINNET.md: $ADDR"
