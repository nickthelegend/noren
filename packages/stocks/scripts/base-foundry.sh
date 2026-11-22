# Sourced by the fork scripts: finds Base's Foundry build (base-anvil / base-forge), which runs Base's
# B20 precompiles. Install: curl -L https://raw.githubusercontent.com/base/base-anvil/HEAD/foundryup/install | bash
# then base-foundryup. It installs beside stock Foundry and never replaces it.
BASE_ANVIL="${BASE_ANVIL:-$(command -v base-anvil || echo "$HOME/.foundry/bin/base-anvil")}"
BASE_FORGE="${BASE_FORGE:-$(command -v base-forge || echo "$HOME/.foundry/bin/base-forge")}"
if [ ! -x "$BASE_ANVIL" ] || [ ! -x "$BASE_FORGE" ]; then
  echo "Setup required: Base's Foundry build (base-anvil, base-forge). Coinbase stocks are B20 precompiles that stock anvil cannot run." >&2
  echo "  curl -L https://raw.githubusercontent.com/base/base-anvil/HEAD/foundryup/install | bash && base-foundryup" >&2
  exit 1
fi
