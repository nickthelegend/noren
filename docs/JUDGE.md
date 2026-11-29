# Noren on Base: judging myself (updated Nov 29 2026, round 3: Base sponsors, roles, public repo)

**Rubric.** Base Stocks Maxxing publishes no criteria or weights. The rules (§7) say equal weights unless the Quest
Page sets others; it sets none. I score five things with equal weight. The track is **Programmable Stock Markets**
("net-new stock market primitives … financing tools …"; one of its examples is "Borrow against your stocks").

| Criterion (equal weight) | Nov 29 a.m. | After Pot | Now | Why |
|---|---|---|---|---|
| Fit to the track and to Base | 8.5 | 8.5 | 9 | Pay with Coinbase tokenized stocks, credit against them, and stock gifts: financing tools on real B20 stocks. Now Base-native end to end: Builder Codes (ERC-8021) on every transaction, Base Account, Basenames, and x402 so agents pay Noren invoices. Still a wide pitch |
| Technical depth and proof | 8.5 | 9 | 9 | 464 tests on a Base mainnet fork and live Base reads, no mocked chain clients. The one deploy command is rehearsed on a mainnet fork with a 12-step e2e on its own fresh deployment. x402 settles real USDC on the fork, and every refusal case is tested |
| Working product | 7.5 | 8 | 8.5 | Every tab, Pot and x402 work on the fork; the read-only MCP server gives agents the same view. Short of 9: nobody outside our test wallets has used it, the Android app has no Pot screen, the Base Account passkey popup isn't exercised headless, and stock gifts arrive as USDC until makers hold stock |
| Readiness and real use | 5 | 5.5 | 6 | The code is public; one command, $1.21 of ETH, and the roles are settled (the deployer). Nick's Nov 29 rule is "forks only until funded", so there's no mainnet address, no hosted URL and no real user yet. The builder code and the CDP Paymaster URL need Nick's accounts |
| Presentation (the film and its flow) | 5.5 | 5.5 | 5.5 | The film draft (`research/films/noren/FILM-DRAFT.md`) opens on the live landing, "Stablecoins, stocks or credit — privately", then the shop's real pop-up checkout, and now includes the Pot and x402 beats. Its flow is good: the product in the first 15 s, real UI, proof beats (the order flipping to Paid, a ruling paid from the bond, the 402 → Paid flip), an honest comparison, and "not for US users" said once. But it isn't recorded, and the X post with the video, which the rules require, doesn't exist. A draft can't score above about 5.5 |
| **Total (equal weights)** | **7.0** | **7.3** | **7.6** | |

## Why it isn't a 9 yet, and who can close each gap
1. **Real use on Base mainnet.** Nick: $1.21 of ETH, then one real stock payment, one real dispute, one real pot and one
   real x402 invoice from people outside our wallets. Readiness goes from 6 to about 8.5. This is the gap that blocks
   a 9; code can't close it, and Nick's rule keeps us on forks until he funds.
2. **The film and the X post** (required to enter). Record the drafted flow on the live app, with a Chatterbox voice.
   Presentation goes from 5.5 to about 8.5.
3. **Keys from Nick's accounts:** the Base builder code (Base Dashboard) and the CDP Paymaster URL. They turn two
   finished integrations from Setup required to live.
4. Code that could still add a little: a Pot screen in the Android app, maker stock inventory (needs funds), and
   CDP Onramp (needs a CDP key).

With 1 and 2 done, the honest total is about 8.6. A 9 needs real users that a judge can look up on Basescan.
