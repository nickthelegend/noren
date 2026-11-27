# Noren on Base: what Nick needs to know and do (Nov 27 2026)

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

## What works today, on a fork of Base mainnet (435 tests)
| Tab | What runs for real | Test |
|---|---|---|
| Pay with USDC | Invoice, payment and signed webhook; private checkout with a browser proof | `pnpm e2e` 9/9, SDK `sdk.fork` |
| Pay with stocks | NVDAc paid through a 1inch Aqua maker at the Chainlink price; the shop gets USDC | SDK `aqua.fork` 4/4, `sdk.fork` |
| Credit against stocks | Underwriter attestation, a line against locked NVDAc, pay later and Pay in 3, repay | SDK `sdk.fork`, `pnpm e2e:credit` 8/8 steps |
| Gifts: time-lock | 100 USDC earns real Aave interest; a link claim bound to one wallet; opens on the day | SDK `tabs.fork` (Nov 27) |
| Gifts: Secret Santa | 4 wallets, invite-only, a one-cycle draw, sealed picks, unwrap in NVDAc and USDC | SDK `tabs.fork`; web `e2e:santa` 1/1 |
| Disputes | Escrow or bond; the merchant's 48 h; the arbiter's 72 h; default refunds; penalties | SDK `tabs.fork` + `protect.fork`; Foundry 26 |

## Nick's to-do, in order
1. **Decide mainnet.**
   - Fund a new deployer with **0.000731 ETH on Base (about $1.19)**, measured Nov 25, in [MAINNET-ASK.md](MAINNET-ASK.md).
   - Put the key and three role addresses (underwriter, CRE forwarder, World ID signer) in `.env.base-deployer`.
   - Say go. The run is `pnpm deploy:mainnet:rehearse`, then `NOREN_BASE_MAINNET_APPROVED=yes pnpm deploy:mainnet`.
   - Makers need USDC and some stock inventory to serve stock purchases.
2. **Host the app**, so the X post and the form have a URL.
3. **Record the film** (draft: `research/films/noren/FILM-DRAFT.md`). It opens on the live landing, "Stablecoins, stocks
   or credit — privately". Post it on X tagging @buildonbase.
4. **Fill the submission form by Dec 12, 23:59 UTC** (once Base links it). Stage: Prototype until mainnet, then Live product. Token: No. Entry: Build New.
   Track: Programmable Stock Markets.
5. **Optional:** build-in-public posts (drafts in `marketing/noren-base-x/BUILD-IN-PUBLIC.md`, none posted).
