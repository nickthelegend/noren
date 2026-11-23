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
| Describe your project in 1–2 sentences | Noren: pay, borrow and gift with your stocks on Base, and every payment can be refunded in days, not 100. Shoppers pay with USDC, Coinbase tokenized stocks or credit against them (the merchant always gets USDC), and a dispute settles in at most 5 days on-chain instead of a card chargeback's ~100. |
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

A card chargeback takes about 100 days; one of us is waiting until March 2027 for a bank to answer one. Noren is one
finance app on Base where every payment can be refunded in days: a protected payment sits in escrow (or behind the
merchant's staked bond), a dispute gives the merchant 48 h and a named arbiter 72 h, silence refunds the buyer, and a
merchant that loses is slashed in public. On top of that, Programmable Stock Markets in practice: pay with Coinbase
tokenized stocks at the Chainlink price through 1inch Aqua makers, borrow against them without selling (Pay in 3,
pay later, privately), and gift them (time-lock gifts, Secret Santa circles; USDC gifts earn Aave interest). Web app,
Noren Merchant, a demo shop and an Android app, with 394 passing tests on a fork of Base mainnet. US users are blocked.

## X post (draft, ≤ 280 characters, attach the film)

> Noren on @buildonbase: pay, borrow and gift with your stocks, and every payment can be refunded in days, not 100.
>
> Coinbase tokenized stocks at the Chainlink price, credit without selling, disputes settled on-chain in ≤ 5 days.
> Not for US users.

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
- buyer protection (NorenProtect: escrow or bond, 48 h merchant, 72 h arbiter, default refunds, slashing, public record);
- gifts (NorenGifts: time-lock gifts with Aave interest on USDC, Secret Santa circles);
- the Noren Android app (Expo), rebuilt in this season from our own earlier Expo codebase (polaris-clockin);
- a Base fork dev stack, 394 tests on Base, and the deployment runbook.

The full ETHGlobal submission is kept in [docs/ethglobal/HACKATHON_SUBMISSION_FORM.md](docs/ethglobal/HACKATHON_SUBMISSION_FORM.md).

## Honest status

- **Fork only.** Nothing is on Base mainnet yet; that needs a funded deployer and Nick's approval.
- **Not on Base:** CCIP, CCTP into Base (not in this build), cross-chain Aqua, World ID, 0G.
- Unaudited hackathon code.
