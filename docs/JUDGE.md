# Noren on Base: judging myself (updated Nov 29 2026, after Pot and the MCP server)

**Rubric.** Base Stocks Maxxing publishes no criteria or weights. The rules (§7) say the Quest Page sets them, and
that weights are equal unless it says otherwise; the Quest Page lists none. So I score five things a Base judge would
look at, with equal weight. The track is **Programmable Stock Markets**: "net-new stock market primitives, e.g. …
financing tools, … market infrastructure", and its example ideas include "Borrow against your stocks".

| Criterion (equal weight) | Nov 29 a.m. | Now | Why |
|---|---|---|---|
| Fit to the track | 8.5 | 8.5 | Pay with stocks, credit against stocks, Pay in 3, and gifts that buy real shares: financing tools on Coinbase's real tokenized stocks. Pot is group money (USDC), not a stock primitive, so it rounds out Gifts but doesn't raise the fit. The pitch is still wide |
| Technical depth and proof | 8.5 | 9 | 452 tests on a Base mainnet fork with real B20 stocks, Chainlink, Aave V3, UMA's OOv3 and 1inch Aqua; no mocked chain clients. The one deploy command is rehearsed on a mainnet fork with a 12-step e2e on its fresh deployment (`docs/proof/mainnet-dryrun.json`). Every tab and Pot is covered end to end, Pot in the browser with three wallets |
| Working product | 7.5 | 8 | Every tab works on the fork, now including a group pot whose rules anyone can read on chain. A read-only MCP server gives agents the same view. Still: nobody outside our test wallets has used it, there is no Pot screen in the Android app yet, and stock gifts arrive as USDC until makers hold stock |
| Readiness and real use | 5 | 5.5 | One command, $1.23 of ETH, re-measured with Pot included, with a sweep, proof files, the README fill, Basescan verification and a mainnet web build. But nothing is on mainnet, there is no hosted URL and no real user. Code can't close this; Nick's deploy can |
| Presentation | 5.5 | 5.5 | The film is drafted, not recorded, and there's no X post. Both are required to enter, and both are Nick's |
| **Total (equal weights)** | **7.0** | **7.3** | |

## What code closed today
- **Pot:** one contract per group, with k-of-n approvals, a small-spend limit, expiring requests, and a pro-rata close.
  It has 11 Foundry fork tests, is in the one deploy command and the rehearsal e2e, and has a screen inside Gifts
  driven by a three-wallet browser e2e.
- **Agent surface:** the Noren MCP server (6 tools, read-only), tested over stdio on the fork.
- **Mainnet path:** no test faucets on a mainnet build; e2e and sweep in the rehearsal; proof files; and
  `new-base-deployer.sh` (Nick runs it).
- **Docs:** budget, maker-inventory plan, Nick's steps, and the TESTING counts.

## What's left, and who can close it
1. **Deploy on mainnet and take real use** (Nick: $1.23 of ETH, then one real stock payment, one real dispute and one
   real pot among friends): Readiness goes from 5.5 to about 8. Code can't do this.
2. **Record the film and post it on X** tagging @buildonbase (required to enter): Presentation goes from 5.5 to
   about 8.
3. **Narrow the pitch**: lead with "pay with your stocks without selling them, or borrow against them". Disputes are
   the trust layer; Gifts and Pot are one beat.
4. Code that could still help: a Pot screen in the Android app, and seeding maker stock inventory (needs Nick's funds
   and a fork test first).

With 1 and 2, the honest total is about 8.3. A 9 needs real users on mainnet that a judge can look up on Basescan.
