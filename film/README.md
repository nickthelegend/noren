# Noren on Base: demo film

A [HyperFrames](https://hyperframes.heygen.com) project. Every product shot is a cut of a live recording of the real
Noren UI (`record/record.mjs`, Playwright + the Chrome DevTools screencast at 1920×1080) against `pnpm dev:all`, which
runs a fork of Base mainnet with `base-anvil` (real Base state, real Coinbase tokenized stocks and Chainlink feeds,
test funds moved from real holders). Nothing is replayed, re-staged, sped up or text-edited; the Noren Merchant secret
key is covered by a visible "redacted" box, and every shot carries the "Base mainnet fork" badge. Spec: `SPEC.md`.

## Re-record and render

```sh
pnpm dev:all                                   # from the repo root (NOREN_SERVER_PORT=8794 NOREN_UNDERWRITER_PORT=8795 if 8790/8791 are taken)
pnpm --filter @noren/web dev                   # http://localhost:5190 (the server's SIWE allowlist includes it)
cd film/record && pnpm install --ignore-workspace
export NOREN_APP_URL=http://localhost:5190 NOREN_SERVER_URL=http://127.0.0.1:8794
node record.mjs landing4
WALLET=fork node record.mjs merchant3 && WALLET=fork node record.mjs linksb
WALLET=fork WALLET_KEY=customer node record.mjs shop6
FUND=1 WALLET=fork WALLET_KEY=customer node record.mjs stockpay6
for t in homeb lockup7 verifyb lineb payin3 credit4c; do WALLET=fork WALLET_KEY=customer node record.mjs $t; done
ROW_TEXT="Chai and samosas" WALLET=fork node record.mjs privcredit-m
WALLET=fork WALLET_KEY=customer node record.mjs repay3
pnpm exec tsx scripts/dev-selfrepay.ts nNVDA     # from the repo root: three real Aqua fills on the nNVDA vault
WALLET=fork WALLET_KEY=customer node record.mjs credit4d
LINK_FILE=link-priv WALLET=fork WALLET_KEY=customer node record.mjs privpay6
SWAP_AMOUNT=0.5 WALLET=fork WALLET_KEY=customer node record.mjs swap3
WALLET=fork node record.mjs paymentsb
cd .. && sh edit/render.sh                      # NO_CUT=1 reuses the footage cuts
```

The voice: `vo/base/*.say.txt` through Chatterbox (`/Volumes/Extreme SSD/Projects/wave1/chatterbox-api/run.sh`, voice
`af_nova`) into `assets/vo/base/*.wav`.

| Path | What |
| --- | --- |
| `record/record.mjs` | the recorder: one take per flow (the Base film uses the takes listed above) |
| `record/wallet.mjs` | the injected test wallet (EIP-1193 + EIP-6963, key kept in Node, Base fork only) |
| `edit/edl.py` | the edit: which take, which seconds, how fast, captions, voice-over placement |
| `edit/build.py` | cuts the footage, writes `compositions/*.html` and `index.html`, places clicks/pops from the takes' own event logs |
| `edit/render.sh` | check + render `renders/noren-base-v1.mp4` and a ≤20 MB web copy |
| `compositions/tech.html` | the hand-made Built on Base card and end card (every other scene is generated) |
| `vo/base/*.txt` | the narration (Chatterbox `af_nova`); `assets/vo/base/*.wav` |

Takes, browser state, footage cuts and renders are gitignored (`record/takes/`, `record/state/`, `assets/footage/`, `renders/`).
