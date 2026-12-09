# Testing: Noren on Base

The tables record the date and network for each run. Base stock tests use Base’s Foundry build, which executes the B20 precompiles. Fork tests use real contracts and transfer balances from real holders on the fork.

## Totals

**465 recorded passes across dated runs.** The November ledger contains 435 checks from November 24–27, 17 additional Pot and MCP checks on November 28, and 12 sponsor checks on November 29. The mobile Pot client lifecycle adds one on December 1. The root suite now runs 65 tests together, including the seven deploy-gate tests already counted separately in the November table. Repeat runs are counted once.

## December 1 verification

| Check | How to repeat | Result |
|---|---|---|
| Root suite including live Chainlink pricing and deploy gates | `pnpm test` | 65/65 |
| Aubelle and mobile unit tests | `pnpm --dir examples/shop test` and `npm --prefix packages/mobile test` | 5/5 and 25/25 |
| Web and mobile type checks | In each package run `./node_modules/.bin/tsc --noEmit` | Both passed |
| Mobile and web Pot client against Base USDC | Start a disposable `base-anvil` fork at block 63763163. From `packages/mobile`, set `NOREN_POT_TEST_RPC` to its loopback URL and run `./node_modules/.bin/tsx --test test/pots.fork.test.ts`. The test uses the existing `packages/stocks/contracts/out/NorenPot.sol/NorenPotFactory.json` artifact. | 1/1. Two wallets contributed 30 USDC each. A 40 USDC spend waited for funding after the second approval. Execution paid the recipient. Closing released 10 USDC to each member and left the pot empty. |

The 61-second demo uses the November 23 Base v2 recording and its original narration. The first 44.2 seconds are the Aubelle purchase and stock settlement (source 03:05.9–03:50.1). The final 17 seconds are a separate Android credit-line opening (source 01:47.5–02:04.5). The network labels remain visible throughout. The original edit is in commit `cf3ebeb`. [Demo MP4](packages/web/public/demo/stock-checkout.mp4)

The mobile test exercises the same client used by Gifts → Group pots. Its UI has a separate handset acceptance check. The November end-to-end and Foundry results below keep their original run dates.

## BLOCKED public checks

- Mainnet deployment and receipts require a funded `NOREN_DEPLOYER_KEY` (Nov 29 budget 0.000747492606 ETH) and `NOREN_BASE_MAINNET_APPROVED=yes`. Live stock checkout needs maker USDC, stock gifts need stock inventory, and credit draws need lending liquidity.
- Public browser and independent-user acceptance require a hosted app, a reachable geo-aware API, funded service signers and eligible participants. Base Account needs a real passkey interaction. Registered attribution and sponsored gas require `VITE_NOREN_BUILDER_CODE` and `VITE_NOREN_PAYMASTER_URL`. CDP Onramp needs server-side credentials and implementation. Basescan source verification needs `ETHERSCAN_API_KEY`. Mobile Privy requires SDK integration and `EXPO_PUBLIC_PRIVY_APP_ID`.
- The submission links require Nick to publish the X video with @buildonbase and submit the form. [Handoff and evidence](docs/NICK.md)

## November suites

| Suite | Command | Chain | Passed |
|---|---|---|---|
| Stock contracts (oracle, gateway = pay with stocks, vault, credit = credit against stocks + Pay in 3, share-backed lines, reputation, 1inch Aqua makers, Dutch-auction liquidations, Earn, self-repaying loans, B20 behaviour, audit regressions, **NorenProtect** buyer protection 26, **NorenGifts** 21 (time-lock, market-lock, group stocking, Secret Santa), **NorenUmaArbiter** 4 against UMA's real OOv3 on Base) | `FORK_BLOCK=60036126 sh packages/stocks/scripts/test-fork.sh` | fresh Base mainnet fork | **240 / 240** in 18 suites (incl. the 6 security-pass tests in docs/SECURITY-BASE.md) at block 60036126 (Fri Nov 20 18:00 UTC) |
| Stocks SDK + underwriter (pay USDC/NVDAc/ETH, Pay in 3, credit lines, Aqua best execution vs Aerodrome, Dutch partial liquidation, Earn → borrow → repay, self-repay, floor decisions, live history, protected payment → dispute → default refund; **the Gifts and Disputes tabs end to end** (`tabs.fork.test.ts`, 5: a time-lock gift earning real Aave interest and claimed by link, a 4-wallet Secret Santa delivering NVDAc and USDC, a contested dispute ruled by the arbiter within 72 h, a silent arbiter, a late merchant)) | `cd packages/stocks && vitest run` (after `sh scripts/fork.sh` + `sh scripts/deploy-fork.sh`) | Base fork + live Base reads | **32 / 32** (Nov 27) |
| Unit, no fork (core: invoices, merchant SDK, live Base Chainlink pricing; server: SIWE, Privy, stores, webhooks, private relay, Reclaim; postman) | `pnpm test` | live Base feeds for pricing | **58 / 58** |
| NorenCreditLine (draws, Pay in 3 at merchants, draw-to-pool, freeze, reports) | `cd packages/credit-line && forge test` | none (unit) | **47 / 47** |
| Private checkout end to end: browser-grade Groth16 proof, payment, 5 on-chain attacks, ASP blacklist with Base USDC's real blacklister, refund to a shielded inbox, signed webhooks | `pnpm e2e` | fresh Base mainnet fork | **9 / 9** Foundry checkout tests + 5/5 attacks reverted (22 s) |
| NorenQuoter on Chainlink Base feeds (EUR, GBP, CHF, CAD, AUD, MXN, BRL, SGD, USDC/USD) | `cd packages/contracts && FOUNDRY_PROFILE=fork forge test` | Base mainnet fork | **5 / 5** |
| Browser wallet (EIP-6963/1193, SIWE accepted by the server, a fork transaction after adding the chain) | `vitest run --config /dev/null packages/web/src/browser-wallet.fork.test.ts` | base-anvil fork | **4 / 4** |
| Aubelle demo shop (webhook verification, orders) | `pnpm --dir examples/shop test` | none | **5 / 5** |
| Noren mobile, pure logic (payment-link parsing, dispute timeline and claim math, gift interest and dividends, amounts) | `cd packages/mobile && npm test` (npm, outside the pnpm workspace) | none | **25 / 25** |
| Server invoice watcher: a real NorenProtect `Paid` log with ref = an invoice id settles the matching invoice; replays and mismatches are refused | `pnpm exec vitest run --config /dev/null packages/server/src/protect-watch.fork.test.ts` (after the stocks fork + `deploy-fork.sh`) | Base fork | **1 / 1** |
| Server NorenProtect index: a real protected payment and dispute appear in the index exactly as the contract reports them | `pnpm exec vitest run --config /dev/null packages/server/src/protect-index.fork.test.ts` (after the stocks fork + `deploy-fork.sh`) | Base fork | **1 / 1** |
| Mainnet deploy gates: no key, no approval flag, no role addresses, a fork stand-in as a role, Anvil's key, no fresh rehearsal from the same deployer; each refused before anything is sent | `pnpm exec vitest run scripts/deploy-mainnet.test.ts` | none (the real script, controlled env) | **7 / 7** |
| Web Secret Santa end to end: four separate browser profiles (four test wallets) join by invite link, draw, seal, reveal and unwrap; three NVDAc gifts and USDC for the member who asked | `pnpm --dir packages/web e2e:santa` (against `pnpm dev:all` + the web app) | Base fork | **1 / 1** (92 s) |

## Buyer protection and gifts (Nov 23)

- **NorenProtect** (26 fork tests, real USDC and NVDAc; the security pass in docs/SECURITY-BASE.md added 4): escrow and bond mode, the merchant's 48 h, the arbiter's 72 h,
  default refunds, prepaid-credit usage, slashing, and the attacks: refund after release, double refund, late merchant,
  late arbiter, griefing (strangers, second disputes, early settle, out-of-window disputes), arbiter swap after
  payment, withdrawing bond that's about to be lost. The worst case is 5 days after a dispute opens.
- **NorenGifts** (21 fork tests, real USDC in the real Aave V3 pool on Base, real NVDAc and Noren's Aqua makers; market-lock with a frozen feed, an early open and a replay; group stocking; a stock delivery that reserves gas for the buy):
  USDC gifts earn Aave interest; link claims are bound to the claimer (no front-running); a US claimant opens a stock
  gift as USDC through a maker; unclaimed gifts go back to the giver; a Secret Santa draw is one cycle, buys each
  sealed pick on reveal day (USDC when the giftee asks or no maker can fill), "organiser pays", and attacks on
  invites, seals and the internal buy step. Circles run in hours in the tests because a fork's Chainlink answers are
  frozen and the makers refuse a round older than 25 h.
- **The mobile app** was run on the Android emulator against `pnpm dev:all` and every screen captured
  (`grokbot/shots/noren-mobile/INDEX.md`): a protected payment, a dispute settled by default after moving the fork's
  clock 48 h, a credit line, a stock payment at Aubelle (signed webhook), a time-lock gift, a Santa circle, send by link
  and claim.

## End-to-end runs (not counted as tests)

| Run | Command | Result |
|---|---|---|
| Full walkthrough in the Noren app (Expo web build, Nov 24) | `pnpm dev:all` + the app, on a fresh Base fork | Onboarding → protected payment → dispute; a real Aubelle order paid **with NVDAc** (1inch Aqua maker) and another **with USDC** (Aubelle: paid); a credit line opened against NVDAc and a 40 USDC invoice **paid from it, in 3** (server: paid); a time-lock gift, a market-lock gift and a group stocking; a 4-wallet **Secret Santa** (setup, chip-ins, draw, reveal, unwrap); send by link and claim; the fork clock moved 48 h → the dispute **settled by default, 120 USDC refunded** and the merchant's record shows the loss |
| Full walkthrough on the web (Nov 24) | `pnpm dev:all` + the web app, at 1440 and 375 | Region gate, sign-in, every app tab, Gifts (time-lock, market-lock, stocking, Santa), checkout, Noren Merchant (home, payments, links, balances, **protection terms and a 500 USDC bond**, settings), a protected payment and a dispute, then the fork clock +48 h → **refunded by default**: no failures, no horizontal overflow, no page errors at either width |
| Mainnet dry run: the exact deploy command (`pnpm deploy:mainnet:rehearse`) on a fork of Base mainnet, then an e2e on that fresh deployment (Nov 28 UTC, with Pot) | `pnpm deploy:mainnet:rehearse` | **53/53 checks, 89 transactions, 0.000498 ETH; e2e 12/12** (escrow payment contested and ruled, default refund, Aave time-lock gift, a 2-of-3 pot: chip-ins, a spend alone, an approved spend, close and claim; NVDAc oracle, no maker yet, sweep): `docs/proof/mainnet-dryrun.json` |
| Group pot in the browser: three test wallets at 375 px make a 2-of-3 pot, chip in, spend 15 alone, request 50 that a second member approves, close and claim (Nov 28 UTC) | `node packages/web/e2e/pot.fork.e2e.mjs` against `pnpm dev:all` + the web app | **PASS**: no page errors, no horizontal overflow; screens in `grokbot/shots/noren-web/pot-0*.png` |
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

## Rerun on Nov 24

Every suite in the table ran again on Nov 24 2026, after the buyer-protection, gifts, UMA, mobile and web changes,
including `pnpm e2e` (9 Foundry checkout tests and 5/5 attacks reverted, then refunded, in 22 s), the NorenQuoter fork
test, the browser-wallet test and Aubelle.

## Not re-run on Base

- `packages/aqua/swapvm-ext` (the NorenOraclePeg / NorenDutchDecay opcode unit suite, 27 + 1 tests on the Robinhood
  build). Its fixtures are Robinhood Chain tokens. The opcodes run on Base in the stock suite above through
  NorenLiquidity and NorenDutchAuction (real SwapVM swaps against the official Aqua on Base).
- The B20 pause branch of `checkTransferable`: the PAUSE_ROLE holder isn't discoverable from logs, so a paused stock
  can't be produced on a fork. The blocklist branch is tested with the issuer's real policy admin.
- CCTP into Base: not in this build (a fork can't receive Circle attestations).

## Gifts and Disputes tabs (Nov 27)

`packages/stocks/sdk/test/tabs.fork.test.ts` makes the same NorenGifts and NorenProtect calls, digests and hashes as
the app (`packages/mobile/src/chain/gifts.ts`, `packages/stocks/sdk/src/protect.ts`), on the fork:
- **Time-lock:** 100 USDC is supplied to the real Aave V3 pool. The link key's signature only works for the wallet it
  names: a thief can submit it, but can't redirect it. The gift opens on day 30 as 100.338401 USDC.
- **Secret Santa:** four wallets join by invite, and a wallet without the invite is refused. The draw is one cycle,
  and a sealed pick can't be changed at reveal. Unwrap delivers two NVDAc picks (0.16291565 NVDAc for 25 USDC) and
  two USDC picks.
- **Disputes:** the merchant contests inside its 48 h, and the arbiter rules 60 USDC back within 72 h; the buyer
  receives 66 USDC, the ruling plus the 10% penalty from the bond. The arbiter can't rule after 72 h, and then anyone
  settles it with the whole claim refunded. A merchant can't contest after 48 h.

Two things this suite found:
- **Makers have no stock to sell until someone sells to them.** Noren's Aqua makers are seeded with USDC only. A Santa
  stock pick, or any purchase of a stock from them, needs NVDAc inventory first. Without it, `buyForGift` reverts with
  `NoMakerLiquidity`, and the gift arrives as USDC (the contract's documented fallback). The test gives the makers
  inventory with a real sale first. On mainnet, the makers need stock inventory as well as USDC.
- **Anvil's `evm_revert` doesn't undo a time warp.** A 30-day warp left the clock offset in place, so later suites read
  stale Chainlink rounds. Each test now puts the clock back to the offset it started with.

## Pot and the MCP server (Nov 28 UTC)

| Suite | Command | Chain | Passed |
|---|---|---|---|
| **NorenPot**: rules readable on chain, member-only chip-ins and spends, a small spend alone, 2-of-4 big spends (no double approval), a spend waiting for money then sent by anyone, expiry, the pro-rata close (285 + 95 of 380 USDC; 0 for a member who put nothing in), bad rules refused, a pot where every spend is a request | `sh packages/stocks/scripts/test-fork.sh --match-contract NorenPotTest` | Base mainnet fork, real USDC | **11 / 11** |
| **Noren MCP server** over stdio: initialize, tools/list (6 tools), the network, an NVDAc quote (Chainlink plus the fork makers' bid; no maker ask yet), the demo merchant's terms and record, a pot and three spend checks (goes out now / needs 2 approvals / refused), bad input answered as an error | `cd packages/stocks && vitest run mcp/noren-mcp.fork.test.ts` (on the stocks fork) | Base fork | **6 / 6** |
| Gifts and Disputes tabs, rerun on the dev:all fork in the same session | `vitest run sdk/test/tabs.fork.test.ts` | Base fork | **5 / 5** |

## Base sponsor technology (Nov 29 UTC)

| Suite | Command | Chain | Passed |
|---|---|---|---|
| **x402** v2 `exact`: the 402 requirements; a paid invoice settled on chain with real USDC (transferWithAuthorization), marked paid, with PAYMENT-RESPONSE; refused: already paid, a replayed nonce, wrong amount, wrong payee, expired, forged signature, too little USDC; unknown invoice | `NOREN_BASE_RPC=… pnpm exec vitest run --config /dev/null packages/server/src/x402.fork.test.ts` | Base mainnet fork | **5 / 5** |
| **Builder Code** (ERC-8021) encoding against Base's documented example, decode, bad codes; **Basenames** jesse.base.eth both ways, unknown name and address | `pnpm exec vitest run packages/web/src/base-sponsors.live.test.ts` | live Base mainnet reads | **5 / 5** |
| A real transaction from a wallet client with the builder-code suffix carries it on chain; Basenames on the fork | `vitest run --config /dev/null packages/web/src/base-sponsors.fork.test.ts` | Base fork | **2 / 2** |
| Mainnet deploy gates, with the roles defaulting to the deployer | `pnpm exec vitest run scripts/deploy-mainnet.test.ts` | none | **7 / 7** |
| Mainnet rehearsal (roles = deployer) | `pnpm deploy:mainnet:rehearse` | Base mainnet fork | 53/53 checks, e2e 12/12, 0.000498 ETH |

## Dec 9 (UTC): one-step launch, x402 end to end, 375 px audit

| Suite or run | Command | Chain | Result |
|---|---|---|---|
| Root offline suite (adds the launch gates and the offline x402 checks) | `pnpm test` | none / live Base pricing | **77 / 77** (was 65) |
| Launch gates: nothing runs without the deployer key, the Builder Code and the yes; an unencodable code is refused | `pnpm exec vitest run scripts/launch-base.test.ts` | none | **4 / 4** |
| x402 before any chain read: version, network, offered requirement, payee, amount, time window, forged signature | `pnpm exec vitest run packages/server/src/x402.test.ts` | none | **8 / 8** |
| x402 on chain: the 402, settlement, replay, refusals, and a **front-run** authorization credited once and never reused | `NOREN_BASE_RPC=… pnpm exec vitest run --config /dev/null packages/server/src/x402.fork.test.ts` | Base mainnet fork | **6 / 6** |
| x402 end to end: Aubelle order → agent pays over x402 → invoice paid (method x402, payer = agent) → shop Paid by webhook → a second payment 409 | `pnpm e2e:x402` against `pnpm dev:all` | Base fork | **6/6 steps** (24.6 s and 17.9 s) |
| Group pot client logic shared by Android and web: memos, shares at close, live requests | `npm --prefix packages/mobile test` | none | **29 / 29** (was 25) |
| Makers seeded with stock (`NOREN_AQUA_MAKER_STOCK=100000000`) | `pnpm dev:all`, then `bestAskForAsset(NVDAc, 0.1)` | Base fork | an ask of **13.22 USDC** for 0.1 NVDAc (before: no ask) |
| 375 px audit of 13 screens (landing, 9 app tabs, new pot, Noren Merchant, docs): overflow, page and console errors, error text | `node packages/web/e2e/audit-375.fork.e2e.mjs` | Base fork | First run: **a crash on Noren Merchant** (stack overflow in wallet discovery), fixed. Rerun: **no overflow and no page errors on any screen** |

Browser e2e now fall back to the installed Google Chrome (headless, throwaway profile) when Playwright's Chromium cache
is missing (`packages/web/e2e/browser.mjs`).
