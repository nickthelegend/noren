# Noren on Base film: spec

**Length** set by the edit (v2: 4:06; Base Stocks Maxxing sets no video limit), 1920×1080, 30 fps.
**Order (v2, Nov 23):** the story (a card dispute the bank expects to resolve in ~100 days, quoted from its written
reply; the merchant is not named) · the spine · the Android app (Home; a protected payment; a one-tap dispute; the
merchant silent for 48 h, shown by moving the fork's clock and captioned so; the default refund and the merchant's
public record; credit against stocks; gifts) · the web (landing, Noren Merchant, Aubelle paid with NVDAc) · built on
Base + end card. Phone scenes put the phone (adb screenrecord, 720×1600) on the right and the caption on the left.

**Look (Noren, unchanged from ETHGlobal).** Linen ground `#efe8db`, navy `#101a3c`, persimmon `#e8643c` for the one
accent per line. Geist captions (38 px), Geist Mono chapter tags and network badges (28 px), Instrument Serif italic for
the emphasis word. The product sits in one 1600×900 window with 22 px corners; under it a chapter tag, a network badge
and one caption line. Navy only for the closing card.

**Voice.** Chatterbox (local, `wave1/chatterbox-api`), voice `af_nova`, exaggeration 0.45, CFG 0.45. Brand words are
spelled for the model in `vo/base/*.say.txt` ("Noh-ren", "Oh-bell", "U S D C"); `vo/base/*.txt` is the script.

**Sound.** Voice and the UI's own clicks (one per real click the recorder logged) and a soft pop when a logged result
lands. No music bed (none is shared across entries).

**Honesty rules on screen.**
- Every product shot is a live take at 1.0×. A cut wait is captioned "cut: n s".
- Network badge on every product shot: "Base mainnet fork · real Base state · test funds". Nothing is on Base mainnet yet.
- The Noren Merchant secret key (a fork test key) is covered by a visible box labelled "secret key · redacted".
- Verify with Coinbase is shown with its real answer for the test wallet (no attestation); Reclaim is a real request
  that is not completed. Neither is drawn as verified.
- The closing card lists what is not on Base in this build (CCTP, CCIP, cross-chain Aqua, World ID).

**Banned:** invented UI, a replayed or re-staged payment, text edited inside a recording, logos redrawn from memory.
