# Noren mobile

Noren: pay, borrow and gift with your stocks on Base, and every payment can be refunded in days, not 100.

The Android (and iOS) app for Noren on Base: pay any Noren checkout with **USDC**, a **Coinbase tokenized stock**
(through NorenGateway at the Chainlink price, filled by 1inch Aqua makers) or **credit against your stocks**
(NorenCredit → credit relay → NorenCreditLine, Pay in 3); **buyer protection** with a live dispute timeline
(NorenProtect: 48 h merchant, 72 h arbiter, otherwise refunded); **Gifts** (Secret Santa circles and time-lock gifts,
NorenGifts); and **send USDC by link**.

The mobile app started from our own earlier Expo codebase (polaris-clockin) and was rebuilt for Noren on Base during the Quest

Expo SDK 57 · React Native 0.86 · expo-router · viem 2.51.3. MIT licensed (see LICENSE).

## Everything runs on a local fork of Base mainnet

This build talks to the Noren stack that `pnpm dev:all` starts on the Mac: an Anvil fork of Base mainnet with real
USDC, real Coinbase tokenized stocks (B20, 8 decimals) and real Chainlink feeds, plus the Noren contracts deployed
on that fork. Nothing here touches Base mainnet. Every number on screen is read from the fork or the Noren server;
anything missing shows **Setup required: …** instead of a value.

Noren is not available to US persons. Onboarding checks `/geo` (a geolocated US visitor is refused) and everyone else
confirms they are not a US person or resident. A US claimant of a stock gift receives USDC instead.

## Run it on the Android emulator

```bash
# 1. On the Mac, from the repo root: the Base fork, the contracts, the Noren server, the underwriter, the relay
NOREN_SERVER_PORT=8794 pnpm dev:all

# 2. The app (npm, standalone: packages/mobile is not part of the pnpm workspace)
cd packages/mobile
npm install
npm run android        # expo run:android: builds the dev client and starts Metro
```

The emulator reaches the Mac's loopback at `10.0.2.2`; the app rewrites `127.0.0.1` / `localhost` in every URL the
server publishes (RPC, underwriter) to `10.0.2.2`. A debug build allows plain `http://` to the dev stack.

A test APK (release build, signed with the debug keystore, for the fork only):

```bash
NOREN_ALLOW_HTTP=1 npx expo prebuild --platform android --no-install    # fork builds may use plain http to the dev stack
cd android && EXPO_PUBLIC_NOREN_API=http://10.0.2.2:8794 ./gradlew assembleRelease
# android/app/build/outputs/apk/release/app-release.apk
```

Without `NOREN_ALLOW_HTTP=1` (any mainnet build) the app is HTTPS-only.

## Environment

| Variable | Default | What |
|---|---|---|
| `EXPO_PUBLIC_NOREN_API` | `http://10.0.2.2:8794` (Android), `http://127.0.0.1:8794` (iOS sim) | The Noren server. `GET /config` gives the chain, RPC and every contract address. |
| `EXPO_PUBLIC_NOREN_RPC` | from `/config` | Overrides the Base fork RPC (a phone on the LAN, a tunnel). |
| `EXPO_PUBLIC_NOREN_WEB` | `http://10.0.2.2:5190` | The Noren web app: "Pay privately", the merchant dashboard. |
| `EXPO_PUBLIC_PRIVY_APP_ID` | unset | Privy sign-in. Not integrated in this build: the option shows **Setup required**. |

## Wallet

A **test wallet for the Base fork**: a private key generated on the device (`viem` `generatePrivateKey`, with
`react-native-get-random-values`) and kept in `expo-secure-store`. It is never displayed, logged or sent anywhere,
and it is labelled "Test wallet N · Base fork" everywhere. On the fork, Settings → **Switch test wallet** holds four
of them (each its own SecureStore key), so one phone can play every member of a Secret Santa circle or chip in to a
stocking as different people. Settings has the fork faucet (`POST /dev/faucet` for USDC and
gas, `POST /dev/stock-faucet` for NVDA), shown only when the server is the local fork.

Send-by-link and gift/circle links carry a fresh one-time key: **whoever has the link can claim it**. The app says so
on every share screen.

## Screens

- **Onboarding**: the pitch, the US check, the test wallet (or Privy: Setup required).
- **Home**: total balance (USDC + stocks at the Chainlink price + credit available), the credit line, protected
  payments needing attention, Coinbase stocks with their own logos, activity from on-chain transfers. Settings opens
  from the header.
- **Pay**: paste or scan a Noren link (`…/#/pay/<invoiceId>`); pay with USDC, a stock or credit. A merchant with
  NorenProtect terms is paid through protection. The fork's demo merchant ("Demo AI video app · Base fork", a demo
  merchant) shows its terms and public record before paying. **Pay privately is web-only in this build**: the app
  opens the web checkout.
- **Gifts**: four modes on NorenGifts.
  - *Time-lock*: a stock or USDC that opens on a date.
  - *Market-lock*: opens when a stock's Chainlink price crosses a line; a stale or paused feed shows "Price feed paused
    or stale — it can't open now" and never opens.
  - *Secret Santa*: one invite link; the draw is committed on-chain; each member sees only their own giftee and seals
    a pick (the salt stays on the phone, per wallet); on reveal day everyone reveals and anyone unwraps; "who got
    what" comes from the Delivered events. Organiser-pays mode.
  - *Group stocking*: many people chip in USDC (public ChippedIn events); on close the pot buys a stock for the
    recipient, USDC on a stale price, no liquidity or by the recipient's choice.
  Every gift shows its live value (`giftValue`), what it earned while waiting (USDC: Aave interest = giftValue −
  principal, variable rate; stock: dividends reinvested through the B20 `multiplier()`, now vs at the gift's block)
  and a chain-time countdown. A 1080×1350 share image (art, amount, "opens …", claim QR) goes to the share sheet. The
  unwrap animation (Reanimated) plays only after the claim / open / unwrap / close transaction succeeded. US
  claimants receive USDC instead of a stock; unclaimed gifts return to the giver.
- **Gifts → Group pots** uses the active test wallet on the Base fork. Include friends by Base address, set an approval count, a single-member spend limit and a request lifetime. Members can chip in, approve a spend, execute an approved request after a top-up, vote to close and claim their share. The list comes from `NorenPotFactory.potsOf`. Older server configurations without `credit.pots` show **Setup required**.
- **Disputes**: live totals for every buyer on the fork (open disputes, refunds in USDC, the median time from
  Disputed to Refunded events), every protected payment of this wallet (NorenProtect `Paid` events from `stocksFromBlock`), a live
  timeline with countdowns, one-tap dispute (the evidence text is hashed on the device; only the hash goes on-chain),
  and "Settle" when a deadline passed. **Merchants**: every merchant that published NorenProtect terms (TermsSet
  events), with its record and bond.
- **Credit** (from Home or Pay): lock a Coinbase stock, live limit from NorenCreditLens, underwriter attestation when
  needed, the line once live, Pay in 3, repay.
- **Send by link** and **Claim**.

First run of each tab shows a short spotlight tour (skippable; replay from Settings).

## Scripts

| Script | |
|---|---|
| `npm run sync-abi` | Copies the ABIs the app calls from `packages/stocks/sdk/src/abi.ts` into `src/chain/abi.ts`. |
| `npm run sync-logos` | Brings Noren's self-hosted logos from `packages/web/public/logos` (sources in its `SOURCES.md`). |
| `npm run sync-art` | Writes `src/ui/art.data.ts` for the 3D art present in `assets/art` (missing files render nothing). Runs before start, android and typecheck. |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests of the pure logic in `src/lib` (link parsing, amounts, dispute and Pay-in-3 math, the ported protection timeline, gift interest and dividend %, market-lock condition, median dispute days). |

Native modules: react-native-reanimated 4 (with react-native-worklets; `babel.config.js` adds the worklets plugin),
react-native-view-shot and expo-sharing need a native rebuild (`npm run android`).

## Not in this build

- Pay privately (the zero-knowledge checkout) and Earn-share collateral: web only.
- Paying with ETH and the Uniswap v4 route comparison of the web checkout.
- Privy: Setup required.
- A NorenProtect-protected invoice payment is not yet read by the Noren server, so the invoice's own status does not
  change from it (the payment and its protection are on-chain).

3D art (assets/art) generated with ChatGPT; the kit is in docs/ART-3D.md.
