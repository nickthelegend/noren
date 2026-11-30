# Deploying Noren to Base mainnet (runbook)

Nothing here runs without Nick. A mainnet deploy spends real ETH, and the traction payments spend real USDC and stock.
Rehearse every step on a fork first (fork first, real funds last). Keys live only in gitignored `.env` files and are
referenced by name; no command below prints one.

## 0. What you need (Nick)

| Item | Why | Rough amount |
|---|---|---|
| A **deployer** EOA, funded with ETH on Base | deploys ~20 contracts (checkout + Privacy Pools + stocks + credit line) | measure with step 1; Base gas is cheap (budget ≈ 0.01 ETH) |
| A **relayer / postman / credit-relay** hot key, a little ETH | relays private payments, posts ASP roots, relays credit reports | ≈ 0.005 ETH |
| **USDC on Base** for the lender pool and one demo maker | Pay in 3 / pay later draw from the pool; makers buy stock at checkout | as much as you want real credit and stock payments to clear (e.g. 50–200 USDC) |
| A wallet holding a little **NVDAc** (or another Coinbase stock) and USDC, **not US-verified** | the real traction payments | e.g. 0.1 NVDAc, 20 USDC |
| `NOREN_BASE_MAINNET_APPROVED=yes` | the deploy script refuses mainnet without it | — |

Put the keys in `.env.base-deployer` (gitignored): `NOREN_DEPLOYER_KEY`, and optionally `NOREN_POSTMAN_ADDRESS`.

## 1. Dry run on a fork (no money)

The whole deploy in one command:

```sh
pnpm deploy:all:dry   # every contract, 51 on-chain checks, the first merchant seeded, the measured cost; writes docs/DEPLOYMENT.md
```

Then the mainnet path itself, rehearsed on a fork with the same code that runs on mainnet (scripts/deploy-mainnet.ts):

```sh
pnpm deploy:mainnet:rehearse   # signs with NOREN_DEPLOYER_KEY on the fork (Anvil #0 if unset); writes docs/MAINNET-ASK.md
```

When Nick says yes, with the funded key and any optional role overrides in `.env.base-deployer`:

```sh
NOREN_BASE_MAINNET_APPROVED=yes pnpm deploy:mainnet
```

It deploys the privacy checkout, the stock contracts (Deploy.s.sol, key read from the environment) and NorenCreditLine,
sets the sequencer feed, verifies the deployed wiring and writes `docs/proof/mainnet.json` plus the two hosted deployment files. It refuses without the flag, without a rehearsal from the same deployer in the last 24 hours,
without a balance that covers the measured cost, and with Anvil's key or a fork stand-in as a role
(`scripts/deploy-mainnet.test.ts`).

The per-part dry runs below remain for rehearsing one piece at a time.

```sh
NOREN_DEPLOYER_ADDRESS=0x<deployer> pnpm deploy:base:dry
```

Forks Base mainnet with `base-anvil` on 127.0.0.1:8705, deploys the privacy checkout from the real deployer address
(impersonated on the fork only), measures gas, prints the ETH it needs with a 1.5× margin, and writes
`deployments/8453-dryrun.json`. Then rehearse the stock contracts on a fork:

```sh
sh packages/stocks/scripts/fork.sh &                  # base-anvil fork on 8720
sh packages/stocks/scripts/deploy-fork.sh            # Deploy.s.sol + demo balances + makers, prints addresses
```

Steps 2 and 3 describe individual components for operators. The combined deploy above already deploys them.

## 2. Deploy the privacy checkout (mainnet)

```sh
NOREN_BASE_MAINNET_APPROVED=yes NOREN_RPC_URL=https://mainnet.base.org pnpm deploy:base
```

Runs the dry run again, refuses to send unless the live balance covers the measured cost, deploys PoseidonT3/T4, the
withdrawal and commitment verifiers, the Entrypoint (ERC1967 proxy), the USDC Privacy Pool and `NorenCheckout`,
registers the pool, checks the wiring, and writes `deployments/8453.json`. Verify on Basescan.

## 3. Deploy the stock contracts (mainnet)

```sh
cd packages/aqua/swapvm-ext && forge build && cd -
cd packages/stocks/contracts
NOREN_BASE_OWNER=0x<owner> NOREN_BASE_UNDERWRITER=0x<underwriter signer> NOREN_BASE_FORWARDER=0x<credit relay key> \
NOREN_BASE_WORLD_ID_SIGNER=0x<verified-human attester> \
base-forge script script/Deploy.s.sol:Deploy --rpc-url https://mainnet.base.org --broadcast --slow --private-key "$NOREN_DEPLOYER_KEY"
```

Deploys (CREATE2, salt `noren-base-v1`) NorenAssetOracle with one NorenRiskFeed per stock over the real Chainlink
tokenized-equity feeds, NorenVault, NorenGateway, NorenCredit, the Noren SwapVM router against the official Aqua,
NorenLiquidity, NorenDutchAuction, NorenReputation (starter line 0), NorenBorrow, the Earn vaults and NorenCreditLens.
Record the printed `NOREN_BASE_*` addresses in `deployments/8453-stocks.json` (same shape as
`packages/stocks/.fork/deployment.json`). Then:

- set the L2 sequencer feed: `NorenAssetOracle.setSequencerUptimeFeed(0xBCF85224fc0756B9Fa45aA7892530B47e10b6433, 3600)`;
- deploy `NorenCreditLine(usdc, forwarder = credit relay key, owner)` from `packages/credit-line`, `setPrivacyPool(entrypoint, pool)`,
  and `fund` it with USDC;
- seed the lender pool (`NorenVault.deposit`) and ship at least one maker (`script/SeedMakers.s.sol` from a maker key
  holding USDC), sized to the payments you expect.

## 4. Run the services

On a small VPS: the merchant server (`packages/server/src/hosted.ts`, reads `deployments/8453.json` and
`deployments/8453-stocks.json`), the ASP postman (`packages/postman`), the underwriter
(`packages/stocks/underwriter`), and the credit relay (`scripts/dev-credit-relay.ts` logic with the relay key). Put
them behind a geo-aware proxy that overwrites the country header and restrict direct access to the origin. The hosted checkout requires a country from `/geo` and refuses US visitors.

Web: `VITE_NOREN_API=<public API URL> pnpm --dir packages/web build:mainnet`, then
deploy `packages/web/dist-mainnet` and `examples/shop` (with `NOREN_CHECKOUT_URL` set to the app's URL).

## 5. Traction (real, never inflated)

Stocks Maxxing scores real onchain usage, and inflating it disqualifies. Only real people paying for real things:
Aubelle orders paid with stock, credit lines opened against stock, Pay in 3 repaid. Every transaction links to
Basescan from Noren Merchant. Don't loop payments between your own wallets.

## 6. Submit

1. An X post with the video demo, tagging **@buildonbase** (and build-in-public posts during the season).
2. The submission form: https://docs.google.com/forms/d/1zotYvkeAtDjR2MKk3qNxyNIAfJ_IPQtzTtjNhOAF8js/viewform —
   track **Programmable Stock Markets**, the X post link. Deadline **Dec 12 2026** (the Quest period); check the form's
   own closing date, which read Dec 5 on Nov 24.
