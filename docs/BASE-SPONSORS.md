# Base sponsor technology in Noren (Nov 29 2026)

Every integration below is real code on Base. Anything that needs an account or key Nick doesn't have yet shows
"Setup required" in the app and is marked **BLOCKED** here with the exact credential. Nothing is mocked.

| Technology | What Noren does with it | Where | Proof | State |
|---|---|---|---|---|
| **Builder Codes (ERC-8021)** | Every transaction the app sends carries Noren's builder code as a calldata suffix (the schema-0 suffix: codes, length, schema id, the 16-byte `8021…8021` marker), so Base attributes the activity to Noren | `packages/web/src/builder-code.ts`; all six wallet clients pass it as viem's `dataSuffix` | Matches Base's documented example byte for byte; on the fork, a real transaction carries the code in its calldata and still succeeds | Code done. **BLOCKED: the builder code itself.** Nick registers Noren on Base Dashboard (dashboard.base.org → Settings → Builder Code) and sets `VITE_NOREN_BUILDER_CODE` |
| **Base Account** (passkey smart wallet) | "Base Account" appears in the wallet picker next to any browser wallet (announced over EIP-6963) and uses the same connect and signing path | `packages/web/src/base-account.ts` (`@base-org/account` 1.1.1) | The browser e2e checks that the app announces it | Done. The passkey popup runs on Base mainnet in a real browser; it isn't exercised headless or on a fork |
| **Paymaster** (gas sponsorship, ERC-7677) | Base Account transactions are sponsored through the SDK's `paymasterUrls` | `base-account.ts` | — | **BLOCKED: a CDP Paymaster URL for Base** (`VITE_NOREN_PAYMASTER_URL`, from a CDP project = Nick's account) |
| **Basenames** | Friends join a pot by `name.base.eth`; members show their primary basename. Lookups go through the Basenames Registry (`0xb947…5a95`), and a reverse name is accepted only when it resolves back to the same address | `packages/web/src/basenames.ts`, Pot screens | `jesse.base.eth` both ways on Base mainnet and on the fork; the Pot browser e2e adds a friend by basename | Done, no key |
| **x402** (v2, `exact` scheme) | An AI agent or any HTTP client pays a Noren invoice with one signed USDC authorization (EIP-3009): `GET /x402/invoices/<id>` answers 402 with the requirements; a `PAYMENT-SIGNATURE` is verified (signature, payee, amount, time window, unused nonce, balance) and settled on chain by Noren itself, then the invoice is marked paid and webhooks fire | `packages/server/src/x402.ts`, wired into the merchant server | Fork test with real Base USDC: the 402 shape, settlement, replay, wrong amount, wrong payee, expired, forged signature, too little USDC | Done. Noren is its own facilitator, so no CDP key is needed |
| **CDP** | Paymaster (above). Onramp ("buy USDC with a card") needs a server-side CDP session token | — | — | **BLOCKED: a CDP API key** (Nick's CDP account). Onramp isn't built |
| **Coinbase tokenized stocks (B20)** | Pay with stocks, credit against stocks, stock gifts | the stock contracts | 452 fork tests | Done (core product) |

## Partners listed on the event page
- **Launch partners** (o1 Exchange, Bankr, Stonks Exchange, Feel.cash, BaseStonk, Hydropump by Hydrex, Clanker, Sento):
  launchpads for projects with a token. Noren has no token, so the form answers **None**, and none of these is
  integrated.
- **Already in the product** (not event sponsors, but Base-native infrastructure): Chainlink feeds on Base, 1inch Aqua
  makers, Aave V3 on Base, and UMA's Optimistic Oracle V3 on Base.
