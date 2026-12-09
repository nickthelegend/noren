# Noren on Base: film plan (Dec 9)

## What exists
| Cut | Length | What it shows | Use |
|---|---|---|---|
| `packages/web/public/demo/stock-checkout.mp4` | 61 s | a $148 Aubelle checkout paid in NVDAc, its receipt, then a stock-backed credit line; captioned and narrated (Chatterbox) | **The submission post now.** Plays on the landing hero |
| `film/renders/noren-base-v2.mp4` | 4:06 | the Nov 26 full tour: landing, merchant, shop, stock checkout, credit, disputes, gifts | Too long for an X post. No Pot or x402 |

Both are cuts of live recordings of the real UI on the Base mainnet fork (`film/record/record.mjs` against
`pnpm dev:all`), with nothing replayed or text-edited. Every shot carries the "Base mainnet fork" badge, and the voice is
Chatterbox (`film/SPEC.md`).

## The ≤3:00 full cut to record next (v3)
The flow follows Nick's film rules:
- the product in the first 15 s;
- the live landing, then the real UI;
- proof beats;
- an honest comparison;
- "not for US users" said once.

| Time | Beat | Recording target | Proof on screen |
|---|---|---|---|
| 0:00–0:12 | The live landing: "Stablecoins, stocks or credit — privately", then the shop's pop-up checkout | `landing4`, `shop6` | the real hosted page |
| 0:12–0:40 | Pay with NVDAc: the maker quote at the Chainlink price, approve, Aubelle flips to Paid | `stockpay6` | the order, the webhook, the fork tx |
| 0:40–1:05 | Credit against stocks: lock NVDAc, the line, pay in 3 | `lockup7`, `lineb`, `payin3` | the attestation and the line |
| 1:05–1:35 | A dispute: the merchant contests, the arbiter rules 40 back from the bond | **new target `dispute-ruling`** | the ruling tx; the merchant's public record |
| 1:35–2:05 | A group pot: a friend added as jesse.base.eth; a 50 USDC request waits until a second friend approves | **new target `pot`** (adapted from `e2e/pot.fork.e2e.mjs`) | the rules card, the approval, Paid |
| 2:05–2:25 | An agent pays an invoice with x402: 402 → one signed USDC authorization → Paid in Noren Merchant | **new target `x402`** (a terminal next to Noren Merchant) | the 402 body, the settlement tx, the invoice Paid |
| 2:25–2:45 | An honest comparison: cards (3%, ~100-day chargebacks, no stocks), a stablecoin checkout (no stocks, no credit), Noren | captions on the real UI | numbers from the docs only |
| 2:45–3:00 | Close: Base mainnet one step away (`pnpm launch:base`), the repo, not for US users | the README proof table | — |

## Before recording
- One fork, the dev server and one headless browser (the machine is shared).
- Re-check every caption against what the screen shows.
- Measure every zoom and keep it at 1.35× or less (film rules).
- Redact the Merchant secret key with a visible box only.
- Use a new music bed; it can't be shared with another entry.

**Status:** this plan isn't recorded yet. Recording and rendering it is the next presentation step; the 61-second
cut is what the X post uses until then.
