# Base Stocks Maxxing: Noren (submission kit)

Two things count as the submission:
1. the **application form** at https://docs.google.com/forms/d/1zotYvkeAtDjR2MKk3qNxyNIAfJ_IPQtzTtjNhOAF8js/viewform
   (Google sign-in required), and
2. a **public X post with the video demo, tagging @buildonbase**.

**Track:** Programmable Stock Markets ($20,000 Base prize pool on the event page, read Nov 25 2026; partner prizes are separate): "net-new stock market primitives, e.g. …
financing tools …". Noren's are pay-with-stocks, credit against stocks, protected payments and programmable gifts.

**Deadline: Dec 12, 2026, 23:59 UTC.** Read on Dec 9: the Quest page FAQ says "complete the submission form by
11:59 PM UTC on December 12, 2026", and its Apply Now button links the form above. The rules (§5.2) say the form takes
the X post link and the track. No judging criteria or weights are published (§7: equal weights unless the Quest Page
sets others), and testnet entries "will not be judged less favorably". Details: [docs/NICK.md](docs/NICK.md).

> **Nick, before you press submit:**
> 1. Decide the Current stage. Today it is **Prototype**: Noren runs on a fork of Base mainnet. After the mainnet
>    deploy ([docs/DEPLOY-BASE.md](docs/DEPLOY-BASE.md)) and the first real payments, pick **Live product**.
> 2. Paste the demo URL (the hosted app once deployed, otherwise the X post with the film).
> 3. Post the film on X with the video demo, tagging @buildonbase (the rules require it), and keep build-in-public
>    posts going: a separate $6,000 award goes to building in public, by community vote.
> 4. The event pages publish no judging weights (rules: equal weights unless the Quest Page sets others). The old
>    "traction 50%" note has no source on the pages, so it's dropped. Manipulating traction still disqualifies (rules §13),
>    so never loop payments between your own wallets.

## What was built during the Quest Period (rules §6.2)

The rules allow pre-existing code if the form "clearly describes what was built during the Quest Period". Paste the
paragraph below wherever the form asks about prior work, and keep the ranges in the README.

> Every commit of Noren is inside the Quest Period (Nov 5 – Dec 12, 2026): the repository's first commit is
> Nov 5, 22:27 UTC. Two stretches:
>
> - **Nov 5–6 (408 commits, `5e6448e..afd3322`):** Noren began as our ETHGlobal entry, on Arc testnet and Robinhood
>   Chain. That build had the privacy checkout (Kohaku Privacy Pools), Noren Merchant, the shop SDK, and credit and
>   pay-with-stocks contracts on Robinhood's stock tokens. It was not on Base.
> - **Nov 22 – Dec 9 (140 commits, `d4c1bcf..base`): the Base edition, built for this Quest.**
>   - Base port: every contract and app moved to Base and Coinbase tokenized stocks (B20 precompiles, Chainlink
>     tokenized-equity feeds, 1inch Aqua makers on Base); Arc, Robinhood Chain, CCTP and World ID removed.
>   - New stock-market primitives: NorenProtect (protected payments with on-chain disputes, refund bonds, public
>     merchant records, UMA's oracle as arbiter) and NorenGifts (time-lock, market-lock on a Chainlink price, group
>     stockings, Secret Santa, all bought as real stock).
>   - New products: the Noren Android app; the web Gifts and Disputes; Noren Merchant's Protection page; the server's
>     dispute index; group pots (NorenPot: friends chip in, every spend follows k-of-n rules anyone can read on chain).
>   - Base-native pieces: Builder Codes (ERC-8021) on every app transaction, Base Account in the wallet picker with
>     Paymaster support, Basenames, and x402 so an AI agent pays a Noren invoice with one signed USDC authorization;
>     a read-only Noren MCP server for agents.
>   - Readiness: a security pass with fixes; the test ledger in TESTING.md (fork, live-read and unit suites); a mainnet
>     deploy rehearsed on a Base fork with an end-to-end run on its fresh deployment; one launch command for the
>     real deploy.
>
> No Noren contract is on Base mainnet yet; the deploy needs a funded deployer.

## Form answers (copy-paste)

| Field | Answer |
|---|---|
| Email / Email address | Nick's email |
| Project name | Noren |
| Full name | Nivesh Gajengi |
| X Handle | Nick's handle |
| Describe your project in 1–2 sentences | Stablecoins, stocks or credit — privately. Noren lets merchants on Base take payments in USDC, Coinbase tokenized stocks (priced by Chainlink, sold through 1inch Aqua makers) or credit against those stocks, the customer can pay privately, the merchant always gets USDC, and merchants can offer on-chain buyer protection. |
| Current stage | **Prototype** (switch to Live product after the mainnet deploy) |
| Does your project have a token? | No |
| Entry type | Build Something New (no token). All code was written during the Quest Period; the Base edition (Nov 22 on) is the work for this Quest, disclosed below. |
| Intended Base track | **Programmable Stock Markets** |
| Launch partners | None (Noren has no token; the launchpad partners are for token launches) |
| What support is most valuable for you? | Introductions to Base merchants and to market makers who want to quote Coinbase tokenized stocks against USDC; a review of the B20 transfer-policy integration by the Coinbase stocks team. |
| Product or demo URL | https://github.com/nickthelegend/noren/tree/base (the hosted app URL once deployed) |
| Why should we select you? | see below |
| Share contact and project details with partners? | Nick's choice |
| Read the Official Rules | Yes |
| Accept the conditions | Yes. Noren refuses US users (geo, a not-a-US-person confirmation, and Coinbase Verified Country). |

### Why should we select you? (≈ 900 characters)

Programmable Stock Markets, at the till. Noren lets any merchant on Base take payment in Coinbase tokenized stocks: the
customer picks a stock, Chainlink prices it, a 1inch Aqua maker buys exactly enough, and the shop gets USDC in the same
transaction. Customers can also borrow against their stocks without selling (a USDC line, Pay in 3), and pay privately
with a zero-knowledge proof so the shop never learns who paid. Two features sit under that: merchants can offer buyer protection
(the merchant has 48 h, a named arbiter 72 h, silence refunds the buyer, a losing merchant is slashed in public, so a
dispute ends in days, not the ~100 of a card chargeback), and Gifts (time-lock, market-lock, group stockings and Secret
Santa, bought as real stock), plus group pots whose spending rules anyone can read on chain. It is Base-native: Builder
Codes on every transaction, Base Account, Basenames, and x402 so AI agents can pay a Noren invoice. Web app, Noren
Merchant, a demo shop and an Android app, tested on a Base mainnet fork. US users are blocked.

## X post (draft, ≤ 280 characters, attach the film)

> Pay with NVDAc or borrow against it. The shop gets USDC. Watch a $148 checkout and a stock-backed credit line on a Base mainnet fork with test funds. Built for Stocks Maxxing @buildonbase. Not available to US users.

Attach [the 61-second MP4](packages/web/public/demo/stock-checkout.mp4).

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

## What was built in the window (Nov 5 – Dec 12 2026)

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
- group pots (NorenPot), x402 invoice payments, Builder Codes, Base Account and Basenames, and a read-only MCP server;
- a Base fork dev stack, the TESTING.md ledger, and one launch command (`pnpm launch:base`).

The full ETHGlobal submission is kept in [docs/ethglobal/HACKATHON_SUBMISSION_FORM.md](docs/ethglobal/HACKATHON_SUBMISSION_FORM.md).

## Honest status

- **Fork only.** Nothing is on Base mainnet yet. One step remains, and it is Nick's: fund the deployer
  (0.000747492606 ETH), add the Builder Code, and run `NOREN_BASE_MAINNET_APPROVED=yes pnpm launch:base`.
- **Not on Base:** CCIP, CCTP into Base (not in this build), cross-chain Aqua, World ID, 0G.
- Unaudited hackathon code.
