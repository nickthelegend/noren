# Testing: Noren on Base

Every suite below ran on **Nov 22–23 2026** against **Base**: either a local fork of Base mainnet run by Base's
Foundry build (`base-anvil` / `base-forge`, which execute the B20 precompiles that Coinbase tokenized stocks live in),
or live Base mainnet reads. No mocked chain clients and no stub token contracts in any suite that touches a chain:
balances come from impersonating real Base holders on the fork, prices from the real Chainlink feeds.

## Totals

**342 tests pass, 0 fail** (plus 3 weekday-only skips when the stock suite runs on a weekend block).

| Suite | Command | Chain | Passed |
|---|---|---|---|
| Stock contracts (oracle, gateway = pay with stocks, vault, credit = credit against stocks + Pay in 3, share-backed lines, reputation, 1inch Aqua makers, Dutch-auction liquidations, Earn, self-repaying loans, B20 behaviour, audit regressions) | `sh packages/stocks/scripts/test-fork.sh` | fresh Base mainnet fork | **189 / 189** at block 60036126 (Fri Nov 20 18:00 UTC); 186 + 3 weekday-only skips at the latest block (Sun Nov 22) |
| Stocks SDK + underwriter (pay USDC/NVDAc/ETH, Pay in 3, credit lines, Aqua best execution vs Aerodrome, Dutch partial liquidation, Earn → borrow → repay, self-repay, floor decisions, live history) | `cd packages/stocks && vitest run` (after `sh scripts/fork.sh` + `sh scripts/deploy-fork.sh`) | Base fork + live Base reads | **25 / 25** |
| Unit, no fork (core: invoices, merchant SDK, live Base Chainlink pricing; server: SIWE, Privy, stores, webhooks, private relay, Reclaim; postman) | `pnpm test` | live Base feeds for pricing | **58 / 58** |
| NorenCreditLine (draws, Pay in 3 at merchants, draw-to-pool, freeze, reports) | `cd packages/credit-line && forge test` | none (unit) | **47 / 47** |
| Private checkout end to end: browser-grade Groth16 proof, payment, 5 on-chain attacks, ASP blacklist with Base USDC's real blacklister, refund to a shielded inbox, signed webhooks | `pnpm e2e` | fresh Base mainnet fork | **9 / 9** Foundry checkout tests + 5/5 attacks reverted (22 s) |
| NorenQuoter on Chainlink Base feeds (EUR, GBP, CHF, CAD, AUD, MXN, BRL, SGD, USDC/USD) | `cd packages/contracts && FOUNDRY_PROFILE=fork forge test` | Base mainnet fork | **5 / 5** |
| Browser wallet (EIP-6963/1193, SIWE accepted by the server, a fork transaction after adding the chain) | `vitest run --config /dev/null packages/web/src/browser-wallet.fork.test.ts` | base-anvil fork | **4 / 4** |
| Aubelle demo shop (webhook verification, orders) | `pnpm --dir examples/shop test` | none | **5 / 5** |

## End-to-end runs (not counted as tests)

| Run | Command | Result |
|---|---|---|
| Credit against stocks, pay later, pay with stocks, relay, repay | `pnpm e2e:credit` against `pnpm dev:all` | **8/8 steps in 16.3 s**: 6 NVDAc + 120 USDC from real Base holders → underwriter attestation (collateral floor, tier 1, 150%) → 2 NVDAc locked ($246.67 at Chainlink, weekend haircut) → 150 USDC line synced to NorenCreditLine in 1.0 s → 7.50 USDC paid later → 0.05979697 NVDAc at $129.82 paid a 7.50 USDC invoice through a 1inch Aqua maker → Drawn and Repaid relayed back to NorenCredit |
| Shopper path in the browser | `pnpm dev:all` + the web app | Aubelle ($248 dress, €225.87 from Chainlink EUR/USD on Base) → Noren checkout → **Pay with stocks: 1.934596 NVDAc at $132.69** through a 1inch Aqua maker → Aubelle shows Paid, confirmed by a signed Noren webhook |

## What changed in the tests for Base (and why)

- **B20 stocks.** Coinbase tokenized stocks are B20 precompiles (EVM code is the single byte `0xef`). Stock Anvil can't
  execute them (`OpcodeNotFound`), so every fork uses `base-anvil` / `base-forge` (`base-foundryup`, installed beside
  stock Foundry). Amounts are 8 decimals.
- **Prices on a fork.** Chainlink answers are frozen at the fork block and are never mocked. Tests that need a price
  move use `NorenRiskFeed`, Noren's owner risk factor over the real feed, which both the oracle and the Aqua makers read
  (the Robinhood build used the Stock Token's multiplier-admin role instead). `_setValueRatio` sizes a move from the
  position's real coverage so a test holds on any day.
- **Weekends.** The 24/5 stock feeds hold Friday's close; on a weekend block the closed-market haircut applies and 3
  weekday-only tests skip. Pin a weekday block with `FORK_BLOCK=<block> sh packages/stocks/scripts/test-fork.sh`.
- **Anvil dev accounts.** On Base mainnet all ten published Anvil accounts carry a third party's EIP-7702 delegation;
  the fork scripts clear it (fork-only state), otherwise USDC's permit checks ERC-1271 on the delegate.
- **Funding.** USDC and WETH from the Uniswap v4 PoolManager, stocks from a real contract that holds hundreds of each
  (`0x51C7…2a7F`), both impersonated on the fork. No `deal()`.

## Product fixes the Base tests found

- Liquidations through Aqua makers reverted on weekends: the makers' closed-market spread exceeded the 3% liquidation
  slippage bound. The bound now adds the oracle's closed-market haircut while the market is closed.
- The Dutch auction's health target missed by one raw unit with 8-decimal collateral; its cushion now covers two raw
  units of collateral value.
- SDK permits used the wall clock for the deadline; a fork can run ahead, so they use the chain's latest block.

## Not re-run on Base

- `packages/aqua/swapvm-ext` (the NorenOraclePeg / NorenDutchDecay opcode unit suite, 27 + 1 tests on the Robinhood
  build). Its fixtures are Robinhood Chain tokens. The opcodes run on Base in the stock suite above through
  NorenLiquidity and NorenDutchAuction (real SwapVM swaps against the official Aqua on Base).
- The B20 pause branch of `checkTransferable`: the PAUSE_ROLE holder isn't discoverable from logs, so a paused stock
  can't be produced on a fork. The blocklist branch is tested with the issuer's real policy admin.
- CCTP into Base: not in this build (a fork can't receive Circle attestations).
