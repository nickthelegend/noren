# Noren on Base: judging myself (Nov 29 2026)

**Rubric.** Base Stocks Maxxing publishes no criteria or weights. The rules (§7) say the Quest Page sets them, and
that weights are equal unless it says otherwise; the Quest Page lists none. So I score five things a Base judge would
look at, with equal weight. The track is **Programmable Stock Markets**: "net-new stock market primitives, e.g. …
financing tools, … market infrastructure", and its example ideas include "Borrow against your stocks".

| Criterion (equal weight) | Score | Why |
|---|---|---|
| Fit to the track | 8.5 | Pay with stocks, credit against stocks, Pay in 3, and gifts that buy real shares: financing tools and market plumbing on Coinbase's real tokenized stocks. "Borrow against your stocks" is one of the track's own examples. The one product spans shops (Pay), credit and gifts, which is wide |
| Technical depth and proof | 8.5 | 435 tests on a Base mainnet fork; real B20 stocks, Chainlink feeds, Aave V3, UMA's OOv3 and 1inch Aqua; no mocked chain clients. The mainnet deploy path is rehearsed end to end on a fork, with an e2e on the fresh deployment (`docs/proof/mainnet-dryrun.json`) |
| Working product | 7.5 | A web app, Noren Merchant, a demo shop and an Android app, every tab walked through. But it is fork only: nobody has used it on Base mainnet, and stock purchases from the makers need inventory they don't have yet |
| Readiness and real use | 5 | One command deploys it for about a dollar of gas, but it hasn't been run: there is no mainnet address, no hosted URL and no real user. The rules say testnet entries aren't judged less favorably. Still, a live product beats a fork |
| Presentation | 5.5 | The film is drafted, not recorded, and no X post exists yet. The X post with a video is a requirement to enter, and the $6,000 build-in-public award depends on X |
| **Total (equal weights)** | **7.0** | |

## What I fixed today
- Test-funds buttons can't appear on a mainnet build (`VITE_NOREN_NETWORK=mainnet`).
- The mainnet deploy now ends with a sweep of the deployer's leftover ETH, writes `docs/proof/mainnet.json`, and fills
  the README table. The rehearsal runs an e2e on the contracts it just deployed.
- A Basescan verification script, `.env.example` names for every mainnet setting, and an honest plan for maker
  inventory (docs/MAINNET.md).

## What would raise it, in order
1. **Deploy on mainnet** (Nick: about $1 of ETH), host the app, and take one real stock payment and one real dispute
   from people outside our own wallets. Readiness goes from 5 to about 8. That is the biggest single gain.
2. **Record and post the film** tagging @buildonbase, opening on the landing ("Stablecoins, stocks or credit —
   privately"). Presentation goes from 5.5 to about 8. It is also required to enter.
3. **Narrow the pitch** to "pay with your stocks without selling them, or borrow against them", with Disputes as the
   trust layer and Gifts as one beat.
4. **Seed a small NVDAc inventory** for the makers, so stock gifts arrive as stock from day one (docs/MAINNET.md).

With 1 and 2 done, the honest total is about 8.
