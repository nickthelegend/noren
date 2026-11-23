# Base Stocks Maxxing: Noren (submission kit)

Two things count as the submission:
1. the **application form** at https://docs.google.com/forms/d/1zotYvkeAtDjR2MKk3qNxyNIAfJ_IPQtzTtjNhOAF8js/viewform
   (Google sign-in required), and
2. a **public X post with the video demo, tagging @buildonbase**.

**Deadline.** The form's conditions say "Ends December 5, 2026, 11:59pm EST" (Dec 6, 04:59 UTC). Our event brief
says Dec 5, 23:59 UTC. Submit before the earlier one: **Dec 5, 23:59 UTC (Dec 6, 05:29 IST)**.

> **Nick, before you press submit:**
> 1. Decide the Current stage. Today it is **Prototype**: Noren runs on a fork of Base mainnet. After the mainnet
>    deploy ([docs/DEPLOY-BASE.md](docs/DEPLOY-BASE.md)) and the first real payments, pick **Live product**.
> 2. Paste the demo URL (the hosted app once deployed, otherwise the X post with the film).
> 3. Post the film on X tagging @buildonbase and keep build-in-public posts going until Dec 5 (25% of the score).
> 4. Traction is 50% of the score and counts only real onchain usage on Base. Never loop payments between your own
>    wallets (inflating traction disqualifies).

## Form answers (copy-paste)

| Field | Answer |
|---|---|
| Email / Email address | Nick's email |
| Project name | Noren |
| Full name | Nivesh Gajengi |
| X Handle | Nick's handle |
| Describe your project in 1–2 sentences | Noren lets merchants accept stablecoins, stocks or credit — privately. On Base, shoppers borrow against their Coinbase tokenized stocks without selling (a credit line, Pay in 3, pay later privately) or pay with them at the Chainlink price, and the merchant always receives USDC. |
| Current stage | **Prototype** (switch to Live product after the mainnet deploy) |
| Does your project have a token? | No |
| Entry type | Build New |
| Intended Base track | **Programmable Stock Markets** |
| Launch partners | None (Noren has no token; the launchpad partners are for token launches) |
| What support is most valuable for you? | Introductions to Base merchants and to market makers who want to quote Coinbase tokenized stocks against USDC; a review of the B20 transfer-policy integration by the Coinbase stocks team. |
| Product or demo URL | the hosted app URL once deployed; until then the X post with the film; repo link |
| Why should we select you? | see below |
| Share contact and project details with partners? | Nick's choice |
| Read the Official Rules | Yes |
| Accept the conditions | Yes. Noren refuses US users (geo, a not-a-US-person confirmation, and Coinbase Verified Country). |

### Why should we select you? (≈ 900 characters)

Base lists "borrow against your stocks" as a Programmable Stock Markets idea; Noren does that and puts it to work at
checkout. Customers pay a shop with Coinbase tokenized stocks: a 1inch Aqua maker, pegged to the Chainlink
tokenized-equity feed, buys the stock and pays the merchant USDC in the same transaction. Or they lock the stock, get a
credit line without selling, and pay later or in three, privately through a Privacy Pool, so the shop never learns
who paid. Stock deposited into Earn becomes Aqua liquidity, and its fees pay the loan down. It reads each stock's B20
transfer policy and pause state before moving it, values it at the total-return feed, and haircuts new risk while US
markets are closed. Noren is a complete product: Noren Merchant, a hosted checkout, the Noren app, an SDK and a demo
shop, with 342 passing tests on a fork of Base mainnet. It blocks US users.

## X post (draft, ≤ 280 characters, attach the film)

> Noren on @buildonbase: pay any shop with your stocks.
>
> Coinbase tokenized stocks (NVDAc, TSLAc, AAPLc) at the Chainlink price, or borrow against them without selling and
> pay later, privately. The merchant gets USDC.
>
> Stocks Maxxing · Programmable Stock Markets. Not for US users.

## Build in public (drafts; post from Nick's account, one every day or two)

1. "Porting Noren to @buildonbase. Coinbase tokenized stocks are B20 precompiles: stock Anvil can't run them, Base's
   own Foundry build can. Every test runs against real Base state."
2. "Chainlink's tokenized-equity feeds on Base give total-return value per token. Noren values NVDAc collateral as
   raw amount × answer, and haircuts new risk 5% while the market is closed."
3. "Pay with stocks: the shopper picks NVDAc, a 1inch Aqua maker pegged to Chainlink buys it, the shop gets USDC. One
   transaction on @buildonbase." (attach a checkout screenshot)
4. "Credit against stocks without selling: lock NVDAc, get a USDC line, pay in 3 at any Noren checkout, privately."
5. "Noren refuses US users: geo, a not-a-US-person confirmation, and Coinbase Verified Country (EAS on Base)."
6. After the mainnet deploy: the Basescan links of the contracts and of the first real payment.

## What was built in the window (Nov 5 – Dec 5 2026)

Noren started at ETHGlobal in November 2026 (showcase noren-bh8wb) on Arc testnet and a Robinhood Chain snapshot. In
this season it was moved to one chain, Base:
- the stock contracts ported to Coinbase tokenized stocks (B20, 8 decimals, issuer transfer policy and pause checks),
  valued at Chainlink's tokenized-equity feeds through a new NorenRiskFeed;
- 1inch Aqua makers on the official Aqua on Base, best execution checked against Aerodrome;
- USDC instead of USDG; the privacy checkout (Privacy Pools) on Base; a same-chain credit relay instead of the
  two-chain CRE bridge;
- Coinbase Verifications (EAS on Base) instead of World ID; a US block;
- a Base fork dev stack, 342 tests on Base, and the deployment runbook.

The full ETHGlobal submission is kept in [docs/ethglobal/HACKATHON_SUBMISSION_FORM.md](docs/ethglobal/HACKATHON_SUBMISSION_FORM.md).

## Honest status

- **Fork only.** Nothing is on Base mainnet yet; that needs a funded deployer and Nick's approval.
- **Not on Base:** CCIP, CCTP into Base (not in this build), cross-chain Aqua, World ID, 0G.
- Unaudited hackathon code.
