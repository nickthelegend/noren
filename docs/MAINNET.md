# Noren on Base mainnet: budget, plan and the one command

Last dry run on Nov 29 2026 (UTC), at fork block 63763163, by `pnpm deploy:mainnet:rehearse` (with Pot, and the three roles defaulting to the deployer). It ran the exact mainnet
code path on a fork of Base mainnet, then an e2e on the fresh deployment. Raw log: [proof/mainnet-dryrun.json](proof/mainnet-dryrun.json).
Prices: Base gas at the time of the run (0.006 gwei), and ETH/USD 1622.19 from Chainlink on Base.

## Budget
| Line | Amount | USD | Needed? | Refundable? | Source |
|---|---|---|---|---|---|
| Deploy gas: 89 transactions, 83,054,578 gas, for 22 contracts (with NorenPotFactory) + 4 Earn vaults, the wiring and the sequencer feed | 0.000498328404 ETH | $0.81 | Yes | No (spent on gas) | dry run, `gas.costWei` |
| **Fund the deployer with** (1.5× the measured gas, for gas price moves) | **0.000747492606 ETH** | **$1.21** | Yes | The unspent part (about 0.00025 ETH) is swept to `NOREN_BASE_SWEEP_TO` at the end | dry run, `gas.fundWei` |
| Maker USDC float: an Aqua maker buys the stock a customer pays with and pays the shop USDC | Your choice; 20 USDC covers demo payments up to $20 | $20 | Only for Pay with stocks | Yes: the USDC stays in the maker's wallet (Aqua records virtual balances) | `SeedMakers.s.sol`, `NOREN_AQUA_MAKER_USDC` |
| Maker gas: approve Aqua, ship and register one strategy per asset (9 assets) | Not measured on a fork yet | about cents at 0.006 gwei | Only for Pay with stocks | No | run `SeedMakers` on a fork first |
| Stock inventory for the makers (NVDAc to sell) | 0 to start, or `NOREN_AQUA_MAKER_STOCK` units per stock the maker holds | the stock's value | No (see the plan below) | Yes: it stays the maker's | `SeedMakers` (`NOREN_AQUA_MAKER_STOCK`) |
| Merchant refund bond (bond mode only) | 0 in escrow mode | $0 | No | Yes, withdrawable | `NorenProtect.setTerms(bondMode=false)` |
| UMA bond for a disputed ruling (`NorenUmaArbiter`) | Per dispute, only if a merchant names UMA | — | No | Returned to the side that wins | UMA OOv3 |

**The only required spend is $1.21 of ETH on Base.** Everything else is optional and only needed to turn on Pay with
stocks for real customers.

## Funding address
Run `sh scripts/new-base-deployer.sh` once. It makes a fresh key, stores it in the gitignored `.env.base-deployer`
(mode 600) and prints only the address to fund. Never fund Anvil's published key: the deploy refuses it.

## The commands
```bash
sh scripts/new-base-deployer.sh
```
```bash
pnpm deploy:mainnet:rehearse
```
```bash
NOREN_BASE_MAINNET_APPROVED=yes pnpm deploy:mainnet
```
```bash
ETHERSCAN_API_KEY=… sh scripts/verify-basescan.sh
```
- **Settings.** The underwriter, the CRE forwarder and the World ID signer **default to the deployer's own address**
  (Nick, Nov 29). So the deployer key also signs credit approvals, CRE reports and World ID attestations. Set
  `NOREN_BASE_UNDERWRITER`, `NOREN_BASE_FORWARDER` or `NOREN_BASE_WORLD_ID_SIGNER` to separate them later. Optional:
  `NOREN_BASE_OWNER` (a Safe) and `NOREN_BASE_SWEEP_TO`. The names are in `.env.example`.
- **The gate.** The broadcast refuses to run without:
  - the approval flag;
  - a rehearsal from the same deployer in the last 24 hours;
  - a balance that covers the measured cost;
  - role addresses that are not fork stand-ins (the default is the deployer).
- **What it writes.** It prints only addresses, then writes `docs/proof/mainnet.json`, fills the README deployment
  table with Basescan links, writes the files the hosted server reads (`deployments/8453.json`, `8453-stocks.json`),
  and sweeps the leftover ETH.
- **The hosted web app:** `VITE_NOREN_API=<server URL> pnpm --dir packages/web build:mainnet` (the app reads its
  network as `VITE_NOREN_NETWORK=mainnet`; no test faucets).

## What the dry run proved on the fresh deployment (e2e 12/12)
- NorenAssetOracle prices NVDAc from Chainlink on Base ($149.61, market closed).
- **Disputes:**
  - 100 USDC held in escrow; the merchant contests at 24 h; the arbiter rules 40 USDC back to the buyer, and the
    merchant gets 60;
  - a silent merchant: anyone settles after 48 h, and the buyer gets 100 USDC back.
- **Gifts:** a 50 USDC time-lock in Aave V3 opens on day 7 as 50.039658 USDC, claimed by a link that only works for
  the wallet it names.
- **Pot:** a 2-of-3 pot takes 60 + 30 USDC; one member spends 10 alone; a 50 USDC spend waits for a second
  approval, then goes out; a 2-of-3 close, and the member who put in a third takes back a third of the 30 left.
- **Makers:** none on a fresh deploy, so Pay with stocks needs one first (below).
- The hosted server boots on the deployment files and serves those contracts. The sweep moves the leftover ETH off
  the deployer.

## Maker inventory: the honest plan
Noren's stock liquidity is a 1inch Aqua maker pegged to Chainlink, through `NorenLiquidity`. The maker needs two
different things, depending on the flow:
| Flow | Maker needs | Day one on mainnet |
|---|---|---|
| Pay with stocks: the customer's NVDAc goes to the maker, and the maker pays the shop USDC | **USDC** | Works once a maker ships with a USDC float (20 USDC → payments up to $20) |
| Credit liquidations, and US claimants opening a stock gift as USDC (the maker buys the stock) | **USDC** | Same float |
| Stock gifts and Secret Santa stock picks delivered as stock (the maker sells NVDAc) | **Stock inventory** | None at first: the gift arrives as USDC (the contract's documented fallback). Inventory builds from every stock payment, because each one leaves the stock with the maker |

1. After the deploy, the maker (Nick's wallet, or a merchant with idle USDC) runs `SeedMakers.s.sol` on mainnet with
   `NOREN_BASE_LIQUIDITY` and `NOREN_AQUA_MAKER_USDC=20000000` (20 USDC per strategy, virtual). Rehearse it on a fork
   first. It is not measured yet.
2. Stock inventory needs no seeding. The first real stock payment gives the maker NVDAc to sell. Until then, Santa
   stock picks arrive as USDC, and the app shows what was delivered.
3. To deliver stock gifts as stock from day one, the maker holds some NVDAc and runs `SeedMakers` with
   `NOREN_AQUA_MAKER_STOCK=<units, 8 decimals>`. Each stock it holds that much of is shipped with that sell-side
   inventory; the others stay USDC-only and are logged. Proven on the fork (Dec 9): with 1 NVDAc, the maker quoted
   0.1 NVDAc for 13.22 USDC, where before it had nothing to sell. The maker carries the stock's price risk.
4. Maker risks: the maker holds stock it bought at the Chainlink price minus the bid spread (0.5%, +3% when the market
   is closed), so it carries price moves. Keep the float small.
