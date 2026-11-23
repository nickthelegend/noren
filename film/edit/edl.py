"""
The Noren on Base film's edit decision list: which real take, which seconds, and what the caption says.
Every shot is a cut of a live recording in record/takes/ (record/record.mjs) against `pnpm dev:all`: a fork of Base
mainnet run by base-anvil (real Base state, real Coinbase tokenized stocks and Chainlink feeds, test funds moved from
real holders). Nothing is re-staged, nothing is sped up; waits that were cut are captioned "cut: n s".
{usdc} {nvda} in a caption become the token's real logo (assets/logos, SOURCES.md).
"""
import json as _json, os as _os, subprocess as _sp

FPS = 30
FORK = "Base mainnet fork · real Base state · test funds"
SITE = "the real website · Base edition"

PHONE_NET = "Base mainnet fork · Android app · test funds"
CLOCK = "Fork clock moved 48 h · fork only"
# Scenes shown in a phone frame (the Android app, recorded with adb screenrecord on the emulator, 720x1600)
PHONE = {"home", "protect", "settle", "credit", "gifts"}

# Beats: (scene, take, [(in, out), ...], zoom, network, captions); captions = (seconds from the beat's start, duration, text)
BEATS = [
    # 02-06 the Noren app on Android (live on the Base fork)
    ("home", "m1-home", [(0.0, 16.0)], None, PHONE_NET, [(0.3, 7.6, "One balance: USDC · <em>Coinbase stocks</em> at the Chainlink price · credit"), (8.2, 7.6, "Every number read live from Base (a fork of mainnet)")]),
    ("protect", "m2-protect", [(4.0, 8.0)], None, PHONE_NET, [(0.1, 3.8, "Card dispute: ~100 days · Noren: <em>5 days at most</em>")]),
    ("protect", "m2-protect", [(12.0, 27.0)], None, PHONE_NET, [(0.1, 6.8, "A protected merchant: 7-day window · 10% penalty · bond-backed"), (7.2, 7.6, "Pay 120 {usdc} USDC with protection")]),
    ("protect", "m2-protect", [(28.0, 31.0)], None, PHONE_NET, [(0.1, 2.8, "Paid, <em>protected</em>: the merchant's bond backs it")]),
    ("protect", "m2-protect", [(46.0, 49.0), (54.0, 58.0)], None, PHONE_NET, [(0.1, 6.8, "Nothing delivered: <em>one tap</em> opens a dispute")]),
    ("protect", "m2-protect", [(62.0, 66.0)], None, PHONE_NET, [(0.1, 3.8, "The evidence stays on the phone; only its hash goes on-chain")]),
    ("protect", "m2-protect", [(76.0, 84.0)], None, PHONE_NET, [(0.1, 7.8, "Merchant must answer in <em>48 h</em>, or the buyer is refunded")]),
    ("settle", "m3-settle", [(0.0, 4.0)], None, CLOCK, [(0.1, 3.8, "Fork clock moved 48 h (fork only): the merchant never answered")]),
    ("settle", "m3-settle", [(6.0, 12.0)], None, PHONE_NET, [(0.1, 5.8, "Anyone can settle: <em>resolveByDefault</em>")]),
    ("settle", "m3-settle", [(14.0, 20.0)], None, PHONE_NET, [(0.1, 5.8, "Refunded: 120 {usdc} + 12 slashed from the bond")]),
    ("settle", "m3-settle", [(30.0, 42.0)], None, PHONE_NET, [(0.1, 11.8, "The merchant's public record: <em>lost by default 1</em> · slashed 12 USDC")]),
    ("credit", "m4-credit", [(5.0, 14.0)], None, PHONE_NET, [(0.1, 8.8, "Credit against stocks: lock 1 {nvda} NVDAc, limit <em>84.49 USDC</em> at 66%")]),
    ("credit", "m4-credit", [(18.0, 21.0), (22.0, 27.0)], None, PHONE_NET, [(0.1, 2.8, "The underwriter signs the terms"), (3.1, 4.8, "Line live on Base: <em>84.48 USDC</em>")]),
    ("gifts", "m5-gifts", [(4.0, 8.0)], None, PHONE_NET, [(0.1, 3.8, "Gifts")]),
    ("gifts", "m5-gifts", [(20.0, 28.0), (30.0, 34.0)], None, PHONE_NET, [(0.1, 7.8, "Time-lock: 1 {nvda} NVDAc opens on a date, dividends reinvested"), (8.1, 3.8, "One link: whoever opens it can claim")]),
    ("gifts", "m5-gifts", [(52.0, 58.0), (62.0, 66.0)], None, PHONE_NET, [(0.1, 5.8, "Secret Santa: a $20 budget, reveal on Dec 25"), (6.1, 3.8, "One invite link for the whole circle")]),
    # 07-10 the web: landing, Noren Merchant, Aubelle, pay with stocks
    ("intro", "landing4", [(0.0, 9.0)], None, SITE, [(0.2, 8.6, "noren on the web: the payment network for merchants and their shops")]),
    ("merchant", "merchant3", [(0.8, 4.8)], None, FORK, [(0.1, 3.8, "Not for US users: every visitor confirms it once")]),
    ("merchant", "merchant3", [(6.4, 9.4)], None, FORK, [(0.1, 2.8, "Juhu Chai House signs in: Privy (email or wallet)")]),
    ("merchant", "merchant3", [(10.0, 13.4)], None, FORK, [(0.1, 3.2, "demo: an injected test wallet · SIWE, no transaction")]),
    ("merchant", "merchant3", [(13.6, 22.8)], None, FORK, [(0.1, 9.0, "Store registered on Base: <em>NorenCheckout.registerMerchant</em>")]),
    ("merchant", "merchant3", [(26.4, 29.6)], None, FORK, [(0.1, 3.0, "A payment link, priced in USDC")]),
    ("merchant", "merchant3", [(30.4, 34.0)], None, FORK, [(0.1, 3.4, "API keys: the secret is shown once <em>(redacted)</em>")]),
    ("shop", "shop6", [(3.6, 15.2)], None, FORK, [(0.1, 4.0, "<em>Riya</em> shops at Aubelle, a demo boutique"), (4.3, 7.2, "Pick a dress · size S · add to bag")]),
    ("shop", "shop6", [(17.8, 23.4)], None, FORK, [(0.1, 5.4, "The bag → <em>Checkout with Noren</em>")]),
    ("shop", "shop6", [(34.8, 41.4)], None, FORK, [(0.1, 6.4, "Four ways to pay: private · USDC · <em>stocks</em> · later")]),
    ("stocks", "stockpay6", [(1.6, 9.0)], None, FORK, [(0.1, 7.2, "Every Coinbase stock you hold, and ETH, at its <em>Chainlink price</em>")]),
    ("stocks", "stockpay6", [(16.8, 23.6)], None, FORK, [(0.1, 6.6, "Pay $148 with 1.154517 {nvda} NVDAc · a <em>1inch Aqua maker</em> buys it")]),
    ("stocks", "stockpay6", [(27.4, 33.6)], None, FORK, [(0.1, 2.6, "Paid with stocks · Aubelle got USDC on Base"), (2.8, 3.3, "Aubelle: paid, confirmed by a <em>signed webhook</em>")]),
]

ORDER = ["story", "home", "protect", "settle", "credit", "gifts", "intro", "merchant", "shop", "stocks", "tech"]
TAGS = {"story": "01 · Why", "home": "02 · Noren app", "protect": "03 · Protected payments", "settle": "04 · Refunded in days",
        "credit": "05 · Credit against stocks", "gifts": "06 · Gifts", "intro": "07 · Noren on the web", "merchant": "08 · Noren Merchant",
        "shop": "09 · Aubelle × Noren SDK", "stocks": "10 · Pay with stocks", "tech": "11 · Noren on Base"}
STORY_DUR = 22.5
TECH_DUR = 16.0

# Voice-over (Chatterbox, voice af_nova): (clip, scene, beat number within the scene, seconds after that beat starts).
VO_AT = [("s1", "story", None, 0.4), ("s2", "story", None, 14.4), ("p1", "home", 0, 0.4), ("d1", "protect", 1, 0.3), ("d2", "protect", 3, 0.2),
         ("d3", "settle", 0, 0.5), ("c1", "credit", 0, 0.3), ("g1", "gifts", 1, 0.2), ("w1", "intro", 0, 0.3), ("b02", "merchant", 0, 1.0),
         ("b03", "shop", 0, 0.3), ("b04", "stocks", 0, 0.3), ("b17", "tech", None, 0.4)]

# ---- derived: segments laid end to end, scene starts, captions
SEGMENTS, CAPTIONS, SCENES = [], [], []
_len = {}
for sc, take, wins, zoom, net, caps in BEATS:
    _len[sc] = _len.get(sc, 0.0)
_starts, t = {}, 0.0
_sc_len = {}
for sc, take, wins, zoom, net, caps in BEATS:
    _sc_len[sc] = _sc_len.get(sc, 0.0) + sum(b - a for a, b in wins)
for sc in ORDER:
    d = TECH_DUR if sc == "tech" else STORY_DUR if sc == "story" else round(_sc_len[sc], 3)
    _starts[sc] = round(t, 3); SCENES.append((sc, round(t, 3), d, TAGS[sc], None if sc in ("tech", "story") else FORK)); t += d
TOTAL = round(t, 3)
_cur = dict(_starts)
_beat = {}
for sc, take, wins, zoom, net, caps in BEATS:
    t0 = _cur[sc]
    _beat.setdefault(sc, []).append(t0)
    for (a, b) in wins:
        SEGMENTS.append((sc, take, a, b, 1.0, zoom, net)); _cur[sc] += b - a
    CAPTIONS += [(round(t0 + r, 3), d, txt) for (r, d, txt) in caps]

VO = [(v, round((_beat[sc][n] if n is not None else _starts[sc]) + off, 2)) for v, sc, n, off in VO_AT]
OFFSET = {}
CARDS = {}
POPS = []

# Redaction boxes over the Noren Merchant secret key (merchant3 take), in take seconds and take pixels (1920x1080)
REDACT_TAKE = "merchant3"
REDACT = {"from": 29.9, "boxes": [(980, 424, 552, 62), (1262, 794, 214, 34)], "shift": [(29.9, 0)]}
