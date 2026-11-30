# Noren on Base: what Nick needs to know and do (updated Dec 1 2026)

## The event, as the pages read on Nov 27
Pages: base.org/stocksmaxxing, base.org/stocksmaxxing/rules, and the Google form linked from them.
- **Deadline: Sat Dec 12, 2026, 23:59 UTC.** This comes from the Quest page FAQ ("by 11:59 PM UTC on December 12,
  2026") and Official Rules §2 (the Quest Period runs Nov 5 – Dec 12).
  - The older Google application form still says "Ends December 5, 2026, 11:59pm EST". That text is stale, and the
    submission form isn't linked from the Quest page yet.
  - If Base links that same old form with the Dec 5 text unchanged, submit by Dec 5 to be safe.
- **Track: Programmable Stock Markets**, a $20,000 Base prize pool.
  - In the page's words: "net-new stock market primitives, e.g., custom portfolios, indexes, structured products,
    financing tools, prediction markets, and market infrastructure."
  - The page's examples include "Borrow against your stocks", which is Noren's credit.
  - No requirements beyond the general rules. The number of winners and the split are not stated.
- **Judging:** no criteria or weights are published. The rules say equal weights unless the Quest Page sets others.
  The "traction 50%" figure in our older notes has no source on today's pages.
- **Required:**
  - a public X post with a video demo tagging @buildonbase;
  - the form;
  - built on, or meaningfully integrated with, Base.
- **Not required:**
  - **Mainnet.** The rules say testnet entries "will not be judged less favorably". But Coinbase stock tokens exist only
    on Base mainnet, so Noren's fork shows real tokens at real prices, while real use needs mainnet.
  - **A Builder Code.** It's listed as a resource only.
- **Out of scope:** projects that enable trading for US users. Noren gates the US.
- **Also:**
  - teams of up to 5, one submission per track;
  - pre-existing code is allowed if the form says what was built in the Quest Period. The kit has that paragraph;
  - manipulating traction disqualifies;
  - a separate $6,000 build-in-public award, decided by community vote on X;
  - winners do ID verification and a W-9 or W-8.
- **Form fields (17):**
  - email, project name, full name, email, X handle;
  - a 1–2 sentence description;
  - stage (Idea / Prototype / Live product), token yes/no, entry type (Build New / Level Up), track;
  - launch partners (or None), the support wanted;
  - product/demo URL;
  - why select you;
  - data sharing yes/no, rules read, conditions accepted.
  - The answers are in [HACKATHON_SUBMISSION_FORM.md](../HACKATHON_SUBMISSION_FORM.md).

## What works today, on a fork of Base mainnet (465 recorded passes)
| Tab | What runs for real | Test |
|---|---|---|
| Pay with USDC | Invoice, payment and signed webhook; private checkout with a browser proof | `pnpm e2e` 9/9, SDK `sdk.fork` |
| Pay with stocks | NVDAc paid through a 1inch Aqua maker at the Chainlink price; the shop gets USDC | SDK `aqua.fork` 4/4, `sdk.fork` |
| Credit against stocks | Underwriter attestation, a line against locked NVDAc, pay later and Pay in 3, repay | SDK `sdk.fork`, `pnpm e2e:credit` 8/8 steps |
| Gifts: time-lock | 100 USDC earns real Aave interest; a link claim bound to one wallet; opens on the day | SDK `tabs.fork` (Nov 27) |
| Gifts: Secret Santa | 4 wallets, invite-only, a one-cycle draw, sealed picks, unwrap in NVDAc and USDC | SDK `tabs.fork`; web `e2e:santa` 1/1 |
| Disputes | Escrow or bond; the merchant's 48 h; the arbiter's 72 h; default refunds; penalties | SDK `tabs.fork` + `protect.fork`; Foundry 26 |
| Group pot | Friends chip in; spends follow k-of-n rules on chain; close and claim shares | Foundry 11, rehearsal, browser e2e, and the Android/web client lifecycle in `packages/mobile/test/pots.fork.test.ts` |
| Agent surface | Read-only MCP server: quotes, merchant protection, disputes, pot rule checks | MCP fork test 6/6 |

## BLOCKED

Mainnet awaits `NOREN_DEPLOYER_KEY` funded with the rehearsal budget below and Nick’s approval. Stock checkout needs maker USDC, stock delivery needs maker inventory, and lending needs USDC liquidity. Hosting needs a public web/API pair, a trusted country header and funded service signers. A public usage claim needs an eligible independent user and a transaction receipt.

Set `VITE_NOREN_BUILDER_CODE` from Base Dashboard for attribution and `VITE_NOREN_PAYMASTER_URL` from CDP for gas sponsorship. CDP Onramp also needs implementation and a server-side CDP key. A Base Account holder needs to complete the passkey popup in a real browser. Mobile Privy needs its SDK integration and `EXPO_PUBLIC_PRIVY_APP_ID`. Basescan verification needs `ETHERSCAN_API_KEY`. The submission needs Nick’s X account and the signed-in form.

## Nick's to-do, in order (exact commands)
Everything runs from `projects/_wt/noren-base` (branch `base`). This round was committed locally. Mainnet deployment and the submission post are pending.
1. **Make the deployer and fund it.** `sh scripts/new-base-deployer.sh` prints the one address to fund. Send it
   **0.000747492606 ETH on Base (about $1.21)**. The leftover gets swept back at the end. Budget: [MAINNET.md](MAINNET.md).
2. **Roles:** the underwriter, CRE forwarder and World ID signer default to the deployer (your Nov 29 call), so there's
   nothing to fill. To separate them later, set `NOREN_BASE_UNDERWRITER`, `NOREN_BASE_FORWARDER`,
   `NOREN_BASE_WORLD_ID_SIGNER`. Optionally add `NOREN_BASE_OWNER` (a Safe) and `NOREN_BASE_SWEEP_TO` (where the
   leftover ETH goes).
3. **Rehearse from the funded key** (fork, no spend): `pnpm deploy:mainnet:rehearse`. It must end with
   "wrote docs/proof/mainnet-dryrun.json".
4. **Deploy (real ETH):** `NOREN_BASE_MAINNET_APPROVED=yes pnpm deploy:mainnet`. It writes `docs/proof/mainnet.json`,
   fills the README table and sweeps the leftover.
5. **Verify on Basescan:** `ETHERSCAN_API_KEY=… sh scripts/verify-basescan.sh`.
6. **Optional, for Pay with stocks:** a maker with a small USDC float (20 USDC), per [MAINNET.md](MAINNET.md#maker-inventory-the-honest-plan).
7. **Host it:** run the server on the deployment files, then build the app with
   `VITE_NOREN_API=<server URL> pnpm --dir packages/web build:mainnet` and serve `packages/web/dist-mainnet`.
8. **Post the [61-second demo](../packages/web/public/demo/stock-checkout.mp4)** on X tagging @buildonbase. It shows the $148 NVDAc checkout and a separate credit line on a Base fork. The longer storyboard in `research/films/noren/FILM-DRAFT.md` adds disputes, Pot and x402. The short cut is available now.
9. **Fill the submission form by Dec 12, 23:59 UTC**, once Base links it. Answers are in
   [HACKATHON_SUBMISSION_FORM.md](../HACKATHON_SUBMISSION_FORM.md). Stage: Live product after step 4 (else
   Prototype). Token: No. Entry: Build New. Track: Programmable Stock Markets.
10. **Optional:** the build-in-public posts (`marketing/noren-base-x/BUILD-IN-PUBLIC.md`), for the $6,000 community award.
