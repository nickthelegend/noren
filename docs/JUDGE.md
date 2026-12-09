# Noren on Base | December 9 self-assessment

**Rubric.** Read on Dec 9: Base Stocks Maxxing publishes no judging criteria or weights. Rules §7 say criteria come
from the Quest Page, "weighted equally unless the Quest Page sets different weights", and the page sets none. Traction
is not named as a criterion; rules §13 only forbid manipulating it. Testnet entries "will not be judged less
favorably". So I score five criteria with equal weight. The track is **Programmable Stock Markets**: "financing
tools"; one of its examples is "Borrow against your stocks".

| Criterion (equal weight) | Nov 29 | Dec 1 | Dec 9 | Evidence |
|---|---:|---:|---:|---|
| Fit to the track and to Base | 9 | 9 | 9 | Spend NVDAc at a shop or borrow against it. Escrow disputes with a 48 h / 72 h clock, programmable gifts and group pots. Builder Codes, Base Account, Basenames and x402 agent payments. |
| Technical depth and proof | 9 | 9 | 9 | Fork e2e of every product flow: pay with stocks, credit, disputes, gifts, Pot in the browser, and x402 from a shop order to a Paid webhook. x402 now credits a front-run settlement once and never twice. The mainnet path is rehearsed with 53 checks and 12 e2e steps. Offline root suite 77/77, mobile 29/29. [Testing ledger](../TESTING.md) |
| Working product | 8.5 | 8.5 | 9 | The 375 px audit of 13 screens found one real crash, a stack overflow on Noren Merchant, now fixed; no screen overflows. Makers can start with stock inventory, so stock gifts arrive as stock. Merchants can copy an agent (x402) link. Short of 10: the Base Account passkey ceremony and a handset walkthrough |
| Readiness and real use | 6 | 6 | 6.5 | Mainnet is one command, `pnpm launch:base`, gated on Nick's ETH, his Builder Code and his yes. It's still on a fork: no public URL and no independent users |
| Presentation | 5.5 | 8 | 8 | The landing page plays the 61-second film recorded on the Base fork. The X post, the Dec 10–12 posts and the ≤3:00 v3 plan are drafted (`docs/X-POSTS.md`, `docs/FILM-PLAN.md`). The post isn't published yet, and v3 isn't recorded |
| **Equal-weight mean** | **7.6** | **8.1** | **8.3** | |

**If traction were weighted heavily** (the event doesn't say so): with no mainnet deploy and no outside users, readiness
would dominate and the score would fall to about 6. Only Nick's funds and launch change that.

## Evidence still needed for a 9
1. **Mainnet with real use (Nick):** 0.000747492606 ETH, the Builder Code, then `NOREN_BASE_MAINNET_APPROVED=yes pnpm
   launch:base`. After that, real receipts from people outside our wallets: one stock payment, one dispute, one pot.
2. **The required X post (Nick):** the 61-second film tagging @buildonbase (`docs/X-POSTS.md`), then the form by
   Dec 12, 23:59 UTC.
3. **The v3 film** (Pot, disputes, x402 beats) per `docs/FILM-PLAN.md`.
