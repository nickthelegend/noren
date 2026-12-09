# X posts for Base Stocks Maxxing (drafts for Nick; nothing is posted)

Post from Nick's account. The submission post is **required**: the rules ask for a public X post with a video demo
tagging @buildonbase, and its link goes in the form. The rest are for the $6,000 build-in-public award (community vote).

Rules for every post:
- Only what is built and tested.
- Say "on a Base mainnet fork" until the deploy exists; no "live on mainnet" before then.
- Not for US users.
- No loops of our own wallets presented as traction (rules §13).

## The submission post (Dec 10–12, attach the 61-second film)
> Pay with your stocks without selling them. Noren lets a shop on @base take Coinbase tokenized stocks: NVDAc is priced
> by Chainlink, a 1inch Aqua maker buys exactly enough, and the shop gets USDC. Or borrow against your stocks and pay in 3.
> Recorded on a Base mainnet fork. Built for Stocks Maxxing @buildonbase. Not for US users.

Video: `packages/web/public/demo/stock-checkout.mp4` (61 s, recorded on the fork). Link: github.com/nickthelegend/noren/tree/base

## Build in public, Dec 10–12 (one a day; each with one screenshot from `grokbot/shots/noren-web/`)
| Day | Post | Asset |
|---|---|---|
| Dec 10 | A trip pot on @base where every spend follows rules everyone can read: 2 of 4 friends approve anything over $20, requests expire in 3 days, and closing hands each friend back their share. Add friends by basename (jesse.base.eth works). @buildonbase | `pot-03-request-waiting.png` |
| Dec 11 | AI agents can pay a Noren invoice with one HTTP request: a 402, one signed USDC authorization (x402), and Noren settles it on @base. Every refusal is tested: replays, wrong payee, expired, forged. @buildonbase | a terminal recording of the x402 fork test |
| Dec 11 | Card chargebacks take about 100 days. On Noren the merchant has 48 h to answer, then a named arbiter has 72 h, and silence refunds the buyer from the merchant's bond. All on @base. @buildonbase | `audit-app-disputes.png` |
| Dec 12 | Every Noren transaction carries our Builder Code (ERC-8021), wallets include Base Account (passkeys), and names resolve through Basenames. One command takes it to mainnet: `pnpm launch:base`. @buildonbase | the README proof table |

## After the mainnet deploy (only once `docs/proof/mainnet.json` exists)
> Noren is on @base mainnet: [Basescan links from docs/proof/mainnet.json]. Shops outside the US can register today. @buildonbase
