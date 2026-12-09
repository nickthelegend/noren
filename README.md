# Noren (暖簾) on Base

> **Accept Coinbase tokenized stocks. Get paid in USDC.** Customers can spend a stock at checkout or keep it as collateral for a USDC credit line. Private USDC checkout, merchant refund protection and stock gifts also run on the Base fork.

Built for Base's **Stocks Maxxing Season**, track **Programmable Stock Markets** ("financing tools"). This is the
ETHGlobal Noren ([showcase](https://ethglobal.com/showcase/noren-bh8wb)) moved to one chain, Base: same product, same
surfaces, same UI. What changed for Base is listed under [Base edition](#base-edition-what-changed-from-ethglobal).

**Not for US users.** Tokenized stocks aren't offered to US persons, and Base Stocks Maxxing excludes projects that
enable trading for US users. The app, the checkout and Noren Merchant refuse visitors geolocated to the US, ask every
other visitor to confirm they aren't a US person, and refuse wallets whose Coinbase Verified Country is US.

Coinbase tokenized stocks are certificates that give economic exposure to a company's shares; they carry no voting or
other rights in the company, and Noren claims none.

## Proof

| What | Where | State |
|---|---|---|
| Stock checkout and credit demo | [Watch the 61-second film](packages/web/public/demo/stock-checkout.mp4) or play it on the landing page with English captions | Recorded on a Base mainnet fork with test funds. The required X post is pending. |
| Base mainnet contracts | [Deployment](#deployment), `docs/proof/mainnet.json` | Pending: one command after funding and approval (Nov 29 gas budget $1.21) ([docs/MAINNET.md](docs/MAINNET.md)) |
| Mainnet dry run: the exact deploy command on a Base mainnet fork, plus an e2e on that fresh deployment | [`docs/proof/mainnet-dryrun.json`](docs/proof/mainnet-dryrun.json) | 53/53 checks, e2e 12/12 (Nov 29 UTC) |
| Fork, live-read and unit tests (including real B20 stocks, Chainlink, Aave V3, UMA and 1inch Aqua) | [TESTING.md](TESTING.md) | 465 recorded passes across dated runs |
| Base sponsors: x402 invoices, Builder Code (ERC-8021), Basenames, Base Account | [docs/BASE-SPONSORS.md](docs/BASE-SPONSORS.md) | x402 5/5 on the fork; Builder Code and Basenames 7 |
| Group pot in the browser, three wallets at 375 px | `packages/web/e2e/pot.fork.e2e.mjs`, screens in `shots/noren-web/pot-0*.png` | PASS Nov 28 |
| Agent surface: the Noren MCP server (read-only: quotes, merchant protection, disputes, pots) | [`packages/stocks/mcp/noren-mcp.ts`](packages/stocks/mcp/noren-mcp.ts) | 6 fork tests |
| Self-judging on the event's rules | [docs/JUDGE.md](docs/JUDGE.md) | 8.1 / 10 (Dec 1 self-assessment) |

## What it is

One product, three surfaces:

| Surface | What it does |
|---|---|
| **Noren Merchant** (`#/dashboard`) | Sign in, create a store (registered on-chain), API keys, payment links priced in USDC or 8 fiat currencies (Chainlink on Base), payments with their method, refunds, balances, signed webhooks, credit-line exposure. Every payment lands as USDC on Base. A **Protection** page publishes NorenProtect terms (arbiter, dispute window, penalty, bond or escrow) and stakes the refund bond from the store's merchant account, with the public record. |
| **Hosted checkout** (`#/pay/<invoice>`) | Four ways to pay: **pay privately** (a zero-knowledge proof made in the browser; the shop never learns the payer), **pay with USDC**, **pay with stocks or crypto** (a 1inch Aqua maker buys the stock at the Chainlink price and pays the shop USDC in the same transaction), **Pay in 3 / pay later, privately** (from a credit line backed by stock). |
| **Noren app** (`#/app`) | Home · Pay · Credit · Gifts · Disputes · Earn · Borrow · Swap · Bridge. Deposit stock into Earn (it becomes 1inch Aqua liquidity and earns fees), borrow against it at 66% → 80% LTV as reputation grows, open a credit line without selling, repay, let the stock's fees pay the loan down. **Gifts** (time-lock, market-lock, group stocking, Secret Santa) and **Disputes** (protected payments, one-tap disputes, settle by default, merchant records) match the phone app. |
| **Noren mobile** (`packages/mobile`, Expo, Android first) | Home · Pay · Gifts · Disputes. Pay with USDC, a Coinbase stock or credit against stocks; protected payments with a one-tap dispute and a live 48 h / 72 h timeline; the merchant's public record; time-lock gifts and Secret Santa circles; group pots with shared spending approvals; send by link. Screens: `grokbot/shots/noren-mobile/`. The mobile app started from our own earlier Expo codebase (polaris-clockin) and was rebuilt for Noren on Base during the Quest. |
| **Noren SDK** | `@noren/core` (merchant API client, invoices, webhooks, private customer), `@noren/stocks/sdk` (pay with stocks, credit, Earn, Dutch liquidations). |

**Aubelle** (`examples/shop`) is a demo boutique that takes Noren with one server file: a $248 dress, a euro estimate
from Chainlink EUR/USD on Base, "Checkout with Noren", and a signed webhook that marks the order paid.

### Base sponsor technology
Details and status are in [docs/BASE-SPONSORS.md](docs/BASE-SPONSORS.md).
- **Builder Codes (ERC-8021):** the web wallet adds Noren’s attribution suffix when its registered code is configured.
- **Base Account:** passkey smart wallet, in the wallet picker.
- **Paymaster:** Base Account can request sponsorship once the CDP Paymaster URL is configured.
- **Basenames:** friends by `name.base.eth`.
- **x402:** agents pay a Noren invoice with one signed USDC authorization.

Builder attribution and sponsorship await account configuration. The CDP onramp still needs implementation and credentials.

### Group pots and the agent surface
- **Group pot** (in Gifts): friends chip USDC into one `NorenPot` contract. The rules are fixed when it's made and anyone
  can read them: who the members are, how many must approve a spend, how much one member may spend alone, and how
  long a request stays open. The chain checks every spend against them. Closing takes the same approvals; then each
  member takes back their share, in proportion to what they put in.
- **Noren MCP server** (`npx tsx packages/stocks/mcp/noren-mcp.ts`, set `NOREN_RPC` and `NOREN_DEPLOYMENT`):
  read-only tools for an AI agent. It can quote a stock payment, read a merchant's protection and dispute record,
  follow a protected payment's deadlines, read a pot, and check a spend against the pot's rules before asking. It
  never signs.

## Run it

You need Node 22+, pnpm 10, Foundry, and **Base's Foundry build** (Coinbase stocks are B20 precompiles that stock
Anvil can't execute):

```sh
curl -L https://raw.githubusercontent.com/base/base-anvil/HEAD/foundryup/install | bash && base-foundryup   # installs base-anvil / base-forge beside stock Foundry
pnpm install
pnpm dev:all                      # a fork of Base mainnet + every contract + servers + Aubelle (prints "Setup required" for anything missing)
pnpm --filter @noren/web dev      # http://localhost:5190
```

Then: Aubelle at http://127.0.0.1:8780 → Checkout with Noren → Pay with stocks. In the app, the wallet menu's **Get
test stock** moves real NVDAc, TSLAc, AAPLc… and USDC from real Base holders to your browser's test key (fork only).
If ports 8790/8791 are taken: `NOREN_SERVER_PORT=8794 NOREN_UNDERWRITER_PORT=8795 pnpm dev:all` and
`VITE_NOREN_API=http://127.0.0.1:8794`.

With the stack running, the end-to-end checks:

```sh
pnpm e2e:x402                     # an AI agent pays a real Aubelle order over x402; the shop sees it paid (6 steps)
pnpm e2e:credit                   # credit against NVDAc, pay later, pay with stocks, repay (8 steps)
node packages/web/e2e/pot.fork.e2e.mjs   # three wallets run a group pot at 375 px, a friend added by basename
pnpm launch:base --check          # what Base mainnet still needs from Nick (nothing is sent)
```

`NOREN_AQUA_MAKER_STOCK=100000000 pnpm dev:all` gives the fork's maker 1 NVDAc to sell, so stock gifts arrive as stock.

## How it works on Base

```
                         Base (one chain)
 customer wallet ──pay with stock──▶ NorenGateway ──▶ 1inch Aqua maker (SwapVM + NorenOraclePeg, Chainlink-pegged) ──USDC──▶ merchant
        │                                  └──────────── NorenAssetOracle ◀── NorenRiskFeed ◀── Chainlink tokenized-equity feeds
        ├──lock stock / Earn shares──▶ NorenCredit ──credit relay──▶ NorenCreditLine ──Pay in 3 / pay later──▶ merchant
        │                               (LTV from NorenReputation: Coinbase Verification, on-time repayments, Reclaim)
        └──shield USDC──▶ Privacy Pools (Kohaku) ──proof made in the browser──▶ NorenCheckout ──USDC──▶ merchant (payer unknown)
```

| Piece | On Base |
|---|---|
| **Coinbase tokenized stocks** | NVDAc `0xb200…108C`, TSLAc `0xb200…0cD0`, AAPLc `0xb200…d1fb`, GOOGLc, METAc, MSFTc, AMZNc, MSTRc: B20 Asset tokens, 8 decimals, from `api.coinbase.com/v1/tokenized-stocks`. Noren reads the issuer's B20 transfer policy (blocklist 5) and pause state before it moves them. |
| **Chainlink Data Feeds** | Tokenized-equity feeds ("Coinbase NVDA" etc.): the total-return value of one token, so value = raw amount × answer. 24/5 with a 5% closed-market haircut on new risk. ETH/USD, USDC/USD, L2 sequencer feed, and 8 fiat feeds for invoice pricing (re-checked at their own rounds with `getRoundData`). |
| **NorenRiskFeed** | A Chainlink-compatible view over each real feed with an owner risk factor that can only lower the price; the oracle and the Aqua makers read it, so a risk haircut moves both together. 1e18 (no change) by default. |
| **1inch Aqua + SwapVM** | The official Aqua `0x1111113C…a90a` on Base. Makers peg to Chainlink with Noren's SwapVM opcodes (NorenOraclePeg, NorenDutchDecay, in a recompiled router): the lender pool and the Earn vaults are makers, stock payments and liquidations sell into them. Best execution is checked against the real Aerodrome pool (nearly empty today). |
| **Credit** | NorenCredit (stock and share collateral, Pay in 3 plans, Dutch-auction partial liquidations), NorenCreditLine (the spendable line, pays merchants, draws privately into the pool), and a **credit relay** keeper that carries line reports between them (on ETHGlobal a Chainlink CRE workflow did this across two chains; on one chain a keeper does). |
| **Reputation** | NorenReputation: LTV 66 → 70 → 75 → 80% from points. **Coinbase Verifications** (EAS on Base: Verified Account) mark a verified human; on-time repayments and Reclaim zkTLS proofs add points. Only a proof kind and a salted commitment go on-chain. |
| **Buyer protection** (NorenProtect) | A protected payment waits in escrow, or the merchant is paid at once against a staked refund bond. The buyer opens a dispute on-chain (reason + evidence hash); the merchant has 48 h to refund or contest, then the merchant's named arbiter has 72 h; silence from either refunds the buyer. Prepaid credits refund pro-rata from the merchant's published usage. A merchant that loses pays a penalty slashed from its bond, and its record (payments, disputes, refunded, lost by default, lost by ruling, won) is public. Worst case: 5 days after a dispute opens, against about 100 days for a card chargeback. |
| **Gifts** (NorenGifts) | Time-lock gifts of a Coinbase stock or USDC (USDC earns Aave V3 interest on Base while it waits; a stock keeps its B20 dividends), for a wallet or for whoever opens a link (the claim is bound to the claimer); a US claimant takes USDC instead; unclaimed gifts go back to the giver. Secret Santa circles: one invite link, a committed draw, sealed picks bought through the Aqua makers on reveal day, "organiser pays". **Market-lock** gifts open only once a stock reaches a price on the live Chainlink feed (a stale feed never opens one), and a **group stocking** pools chip-ins from several wallets into one stock gift. |
| **Privacy** | 0xbow Privacy Pools via the Ethereum Foundation's Kohaku SDK: USDC shielded on Base, a Groth16 proof made in the browser and bound to one invoice; the merchant relays it and the payer's address never appears. Refunds go to a shielded inbox. |

## Tests

The dated suite ledger contains **465 passes**. On Dec 1 the root suite passed 65/65 (including the seven deploy-gate tests), mobile logic passed 25/25, and the new mobile Pot client passed a two-wallet lifecycle on a fresh fork. The earlier contract and browser results retain their original dates. [Commands and coverage](TESTING.md)

| Suite | Passed |
|---|---|
| Stock contracts on a fresh Base mainnet fork (incl. NorenProtect 26, NorenGifts 21, NorenUmaArbiter 4; security pass in docs/SECURITY-BASE.md) | 240 / 240 (weekday block) |
| Stocks SDK + underwriter, incl. the Gifts and Disputes tabs end to end (fork + live Base) | 32 / 32 |
| Unit (`pnpm test`, live Base Chainlink pricing) | 58 / 58 |
| NorenCreditLine | 47 / 47 |
| Private checkout e2e (`pnpm e2e`) | 9 / 9 + 5/5 on-chain attacks reverted |
| NorenQuoter on Base feeds | 5 / 5 |
| Browser wallet on a Base fork | 4 / 4 |
| Aubelle | 5 / 5 |
| Noren mobile (pure logic) | 25 / 25 |
| Server invoice watcher (NorenProtect `Paid` → invoice, fork) | 1 / 1 |
| Server NorenProtect index (real pay + dispute, fork) | 1 / 1 |
| Web Secret Santa e2e: four browsers, four test wallets (fork) | 1 / 1 |

End to end: `pnpm e2e:credit` runs credit against stocks → pay later → pay with stocks → relay → repay in **8/8 steps,
16.3 s**; in the browser, Aubelle's $248 dress paid with **1.934596 NVDAc** through a 1inch Aqua maker, confirmed by a
signed webhook.

## Base edition: what changed from ETHGlobal

| ETHGlobal (Nov 2026) | Base edition |
|---|---|
| Arc testnet (settlement, privacy, credit line) + Robinhood Chain mainnet snapshot (stocks) | **One chain: Base** (a Base mainnet fork in dev) |
| Robinhood Stock Tokens (18 decimals), `uiMultiplier` | Coinbase tokenized stocks (B20, 8 decimals), total-return Chainlink feeds |
| USDG | USDC |
| Chainlink CRE credit bridge, CRE pricing, CCIP, CCTP, cross-chain Aqua, settle-to-Arc | A same-chain credit relay; Chainlink feeds read directly on Base; **not on Base**: CCIP, CCTP into Base (not in this build), cross-chain Aqua |
| World ID, 0G second opinion | Coinbase Verifications (EAS on Base); the deterministic underwriter alone |
| — | US block (geo + confirmation + Verified Country) |

## Built during the Quest

Every commit is inside Base's Quest Period (Nov 5 – Dec 12, 2026; the first commit is Nov 5, 22:27 UTC):
- `5e6448e..afd3322` (Nov 5–6) is the ETHGlobal build on Arc and Robinhood Chain;
- `d4c1bcf..` (Nov 22 on) is the Base edition for this Quest.

Details are in [HACKATHON_SUBMISSION_FORM.md](HACKATHON_SUBMISSION_FORM.md#what-was-built-during-the-quest-period-rules-62).

## Deployment

**Base mainnet is one step away, and that step is Nick's** (no spend without his yes): fund the deployer with
**0.000747492606 ETH (about $1.21)**, set his Base Builder Code, and run

```sh
NOREN_BASE_MAINNET_APPROVED=yes pnpm launch:base   # rehearse -> deploy -> verify -> mainnet web build; pnpm launch:base --check lists what's missing
```

| Contract | Base mainnet | Mainnet dry run on a fork (2026-11-29, block 63763163; Anvil's deployer, so fork-only addresses) |
|---|---|---|
| NorenCheckout | BLOCKED: Nick's ETH + Builder Code + go | `0xa13dd94a…4122` |
| NorenGateway | BLOCKED: Nick's ETH + Builder Code + go | `0xBd999bab…6850` |
| NorenCredit | BLOCKED: Nick's ETH + Builder Code + go | `0xB99D1017…D775` |
| NorenCreditLine | BLOCKED: Nick's ETH + Builder Code + go | `0xf76f9a0c…41d7` |
| NorenLiquidity | BLOCKED: Nick's ETH + Builder Code + go | `0x72c59d5e…0441` |
| NorenAssetOracle | BLOCKED: Nick's ETH + Builder Code + go | `0x389F19c1…c301` |
| NorenProtect | BLOCKED: Nick's ETH + Builder Code + go | `0x62509411…ab19` |
| NorenUmaArbiter | BLOCKED: Nick's ETH + Builder Code + go | `0x06eaCdD3…FC99` |
| NorenGifts | BLOCKED: Nick's ETH + Builder Code + go | `0x52eb7206…d86E` |
| NorenPotFactory | BLOCKED: Nick's ETH + Builder Code + go | `0x9b3C874e…673e` |
| NorenBorrow | BLOCKED: Nick's ETH + Builder Code + go | `0x41Ace0f2…0684` |
| NorenVault | BLOCKED: Nick's ETH + Builder Code + go | `0xC0579cE3…BfcD` |
| NorenReputation | BLOCKED: Nick's ETH + Builder Code + go | `0x8b3E22ff…186B` |
| NorenDutchAuction | BLOCKED: Nick's ETH + Builder Code + go | `0x11fe40F4…78Ec` |
| NorenCreditLens | BLOCKED: Nick's ETH + Builder Code + go | `0x58EF4B39…d7fF` |

All 22 contracts and vaults are in [`docs/proof/mainnet-dryrun.json`](docs/proof/mainnet-dryrun.json). The deploy fills the mainnet column with Basescan links.

**Base mainnet: pending, needs a funded deployer** (`NOREN_DEPLOYER_KEY`) and `NOREN_BASE_MAINNET_APPROVED=yes`. Nothing is
on mainnet yet. The ask, with the measured cost (about 0.00049 ETH, under $1, at the November rehearsal gas price), the settings and the
one command, is in [docs/MAINNET.md](docs/MAINNET.md) (budget, plan, maker inventory) and [docs/MAINNET-ASK.md](docs/MAINNET-ASK.md) (the rehearsal's own output):

```sh
pnpm deploy:mainnet:rehearse                          # the exact mainnet code path on a fork: 53/53 checks in the Nov 29 rehearsal, the cost in ETH and USD
NOREN_BASE_MAINNET_APPROVED=yes pnpm deploy:mainnet   # Base mainnet (refuses without the flag, a fresh rehearsal and a funded key)
```

`pnpm deploy:all:dry` rehearses the whole deploy in one run on a fresh fork of Base mainnet:
- deploys every contract (all 21 in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md));
- verifies every constructor argument and cross-contract wire on-chain (51/51 checks);
- sets the sequencer feed;
- seeds the first merchant (store, NorenProtect terms with UMA as arbiter, a minimum and a 500 USDC bond);
- measures the deployer's cost: 90 transactions, 81.5M gas, about 0.00049 ETH at today's Base gas price.

## BLOCKED for the public launch

- Mainnet needs a funded `NOREN_DEPLOYER_KEY` and Nick’s explicit broadcast approval. The November 29 rehearsal budget was **0.000747492606 ETH**. Stock purchases at checkout also need maker USDC, stock delivery needs stock inventory, and credit draws need funded lending contracts.
- Public use needs hosted web and API URLs behind a geo-aware proxy, funded service signers and eligible external participants. There are no public Base payment receipts or verified users in this edition.
- Builder attribution needs `VITE_NOREN_BUILDER_CODE`, sponsorship needs `VITE_NOREN_PAYMASTER_URL`, and the unbuilt onramp needs server-side CDP credentials. The Base Account passkey still needs a real-browser ceremony. Optional Basescan source verification needs `ETHERSCAN_API_KEY`. Mobile Privy needs its SDK integration and `EXPO_PUBLIC_PRIVY_APP_ID`.
- Submission needs Nick’s X post with the film tagging @buildonbase and the form submitted from his account. [Nick’s handoff](docs/NICK.md)

## Honest limits

- **Runs on a fork today.** Everything above runs on a local fork of Base mainnet with real Base state. Nothing is
  deployed on Base mainnet yet: that needs a funded deployer and Nick's approval ([docs/DEPLOY-BASE.md](docs/DEPLOY-BASE.md)).
  The rules allow a testnet or fork entry ("will not be judged less favorably"), but Coinbase stock tokens exist only on
  Base mainnet, so real use needs the mainnet deploy.
- **Makers need stock inventory.** Noren's makers start with USDC only, so buying a stock from them (a Santa stock pick)
  works only after someone has paid or sold with that stock. Until then the gift arrives as USDC, by design.
- **Liquidity.** On a fork, the demo makers are funded from real holders. On mainnet, makers need real USDC; Aerodrome's
  stock pools hold almost nothing today, which is why Noren pegs makers to Chainlink.
- **Credit relay.** One keeper key is the forwarder of NorenCredit and NorenCreditLine. It is trusted to relay faithfully
  (the ETHGlobal build used CRE simulation, also with a trusted signer).
- **Weekends.** Stock feeds hold Friday's close; Noren widens spreads and haircuts new risk while US markets are closed.
- **CCTP into Base** isn't built; the Bridge tab says so. Swaps are public; only "pay privately" and "pay later,
  privately" hide the payer, and the checkout says which is which.
- **Arbiters.** Each merchant names its arbiter (an address: a person, a multisig or an adapter contract). Noren ships
  one adapter, **NorenUmaArbiter**, on UMA's OptimisticOracleV3 on Base (`0x2aBf…500c`): after a merchant contests,
  anyone asserts the fair refund with UMA's USDC bond (identifier `ASSERT_TRUTH2`; Base's whitelist doesn't take the
  oracle's default `ASSERT_TRUTH`), and an undisputed assertion rules it on NorenProtect. It works end to end against
  the real oracle on the fork (4 tests). A disputed assertion goes to UMA's DVM vote, which a fork can't run; NorenProtect
  then refunds the buyer when the 72 h arbiter window closes. The demo merchant in the app names a fork dev account.
- **Gifts.** A Santa draw is public on Base once drawn (the app shows each member only theirs); the organiser's seed,
  invite key and pick salts live on the phone that created them. A gift that buys a stock needs a maker that holds
  that stock; on a fresh fork the makers hold only USDC until someone sells them stock, and a pick then arrives as USDC.
  Mystery box and red envelopes are not built.
- **Mobile.** Android test APK on the fork only; Privy sign-in is Setup required. "Pay privately" opens Noren's private
  checkout in an in-app browser: its Groth16 proof needs WebAssembly, which React Native's Hermes engine lacks, so the
  private balance lives in that browser rather than in the app's wallet.
- **All contracts are unaudited hackathon code.** The ETHGlobal security review (most contracts are shared) is in
  [docs/ethglobal/SECURITY.md](docs/ethglobal/SECURITY.md); the Base changes and the fixes the Base tests found are in
  [TESTING.md](TESTING.md#product-fixes-the-base-tests-found).

## Docs

[TESTING](TESTING.md) · [DEPLOY-BASE](docs/DEPLOY-BASE.md) · the in-app Docs (`#/docs`) and Terms / Privacy / Not offered in the US (`#/legal/*`) · [the demo film](film/README.md) · [API](docs/API.md) · [Aubelle](docs/SHOP.md) ·
[Reclaim](docs/RECLAIM.md) · [the ETHGlobal build's docs](docs/ethglobal/README.md)

## License and attributions

| Part | License |
|---|---|
| Noren (everything not listed below) | MIT, Copyright (c) 2026 Nivesh Gajengi ([LICENSE](LICENSE)) |
| `packages/aqua/swapvm-ext` (`NorenOraclePeg`, `NorenDutchDecay`, `NorenAquaSwapVMRouter`) | Degensoft SwapVM-1.1 (`LicenseRef-Degensoft-SwapVM-1.1`). **Powered by SwapVM — © Degensoft Ltd 2025.** A Modified Work; changes and build steps in its [NOTICE](packages/aqua/swapvm-ext/NOTICE). Non-commercial hackathon use. |
| Vendored Privacy Pools contracts (`packages/contracts/lib/privacy-pools-core`) | Apache-2.0; files keep their headers ([NOTICE](NOTICE)) |

No endorsement by Coinbase, Base, 1inch, Degensoft, 0xbow, Chainlink or the Ethereum Foundation is implied. The app icon
and illustrations were generated with ChatGPT; the ambient art film with Google Gemini (Veo), which keeps its visible mark. The checkout demo uses recorded fork transactions and the original Chatterbox narration.
Fonts: Geist, Geist Mono, Instrument Serif, Urbanist and Space Mono (OFL).
