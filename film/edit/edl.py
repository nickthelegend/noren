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
# v3 (Nov 23): opens on the live Android app, then the chargeback story, a protected payment refunded in days, the Secret
# Santa draw and unwrap, credit against stocks, and paying a shop with stocks on the web. Phone takes: adb screenrecord
# on the emulator (release APK) against `pnpm dev:all`, Nov 23.
BEATS = [
    # 01 the Noren app, live (m7-home: Home, the stock list, back up, Gifts)
    ("home", "m7-home", [(0.0, 13.2)], None, PHONE_NET, [(0.3, 6.2, "Noren on Android, live on a <em>Base mainnet fork</em>"), (6.8, 6.2, "One balance: USDC · <em>Coinbase stocks</em> at the Chainlink price · credit")]),
    # 03 a protected payment, then a dispute (m8-dispute)
    ("protect", "m8-dispute", [(0.0, 3.0)], None, PHONE_NET, [(0.1, 2.8, "Pay: merchants that offer <em>protection</em>")]),
    ("protect", "m8-dispute", [(6.0, 11.0)], None, PHONE_NET, [(0.1, 4.8, "The demo merchant's terms: 7-day window · 10% penalty · a staked bond")]),
    ("protect", "m8-dispute", [(15.0, 19.0)], None, PHONE_NET, [(0.1, 3.8, "Pay 120 {usdc} USDC with protection")]),
    ("protect", "m8-dispute", [(20.0, 24.0)], None, PHONE_NET, [(0.1, 3.8, "Paid, <em>protected</em>: the merchant's bond backs it")]),
    ("protect", "m8-dispute", [(39.0, 46.0), (51.0, 57.0)], None, PHONE_NET, [(0.1, 6.8, "Nothing delivered: <em>one tap</em> opens a dispute"), (7.1, 5.8, "Only a hash of the evidence goes on-chain")]),
    ("protect", "m8-dispute", [(68.0, 73.0)], None, PHONE_NET, [(0.1, 4.8, "The merchant must answer in <em>48 h</em>, or the buyer is refunded")]),
    # 04 refunded in days (m9-settle, after the fork's clock moved 48 h)
    ("settle", "m9-settle", [(0.0, 6.0)], None, CLOCK, [(0.1, 5.8, "<em>Fork clock moved 48 h</em> (fork only): the merchant never answered")]),
    ("settle", "m9-settle", [(6.0, 12.0)], None, PHONE_NET, [(0.1, 5.8, "Anyone can settle: refunded 120 {usdc} + 12 from the merchant's bond")]),
    ("settle", "m9-settle", [(27.0, 35.0)], None, PHONE_NET, [(0.1, 7.8, "The merchant's public record: <em>lost by default</em> · 24 USDC slashed")]),
    ("settle", "m9-settle", [(46.0, 49.7)], None, PHONE_NET, [(0.1, 3.5, "Disputes, read from the chain: median <em>2.0 days</em>")]),
    # 05 Secret Santa: the draw, a sealed pick, then everyone unwraps together (m6-santa-a, m6b)
    ("gifts", "m6-santa-a", [(0.0, 8.0)], None, PHONE_NET, [(0.1, 3.8, "Secret Santa #2: <em>4 labelled test wallets</em>, $20 each"), (4.1, 3.8, "Draw names: a committed seed + a block hash")]),
    ("gifts", "m6-santa-a", [(18.0, 29.0)], None, PHONE_NET, [(0.1, 5.8, "Test wallet 1 sees only its giftee and picks <em>NVIDIA</em>"), (6.1, 4.8, "The pick is sealed on-chain")]),
    ("gifts", "m6b", [(2.0, 8.0)], None, PHONE_NET, [(0.1, 2.9, "cut: the other wallets seal picks · a real 5-min wait"), (3.1, 2.8, "Test wallet 3 <em>reveals</em> its own sealed pick")]),
    ("gifts", "m6b", [(15.5, 28.0)], None, PHONE_NET, [(0.1, 4.6, "4 of 4 revealed: <em>unwrap together</em>"), (5.0, 7.3, "Bought as real stock: 0.1447 {nvda} NVDAc for each")]),
    ("gifts", "m6b", [(34.0, 41.5)], None, PHONE_NET, [(0.1, 7.3, "Who got what: <em>20 USDC</em> to the one who asked for USDC")]),
    # 06 credit against stocks (m4-credit)
    ("credit", "m4-credit", [(5.0, 11.0)], None, PHONE_NET, [(0.1, 5.8, "Credit against stocks: lock 1 {nvda} NVDAc, limit <em>84.49 USDC</em> at 66%")]),
    ("credit", "m4-credit", [(18.0, 21.0), (22.0, 26.0)], None, PHONE_NET, [(0.1, 2.8, "The underwriter signs the terms"), (3.1, 3.8, "Line live on Base: <em>84.48 USDC</em>")]),
    # 07-08 the web: a shop with the Noren SDK, paid with stocks
    ("shop", "shop6", [(3.6, 9.0)], None, FORK, [(0.1, 5.2, "<em>Aubelle</em>, a demo shop on the web with the Noren SDK")]),
    ("shop", "shop6", [(34.8, 41.4)], None, FORK, [(0.1, 6.4, "Four ways to pay: private · USDC · <em>stocks</em> · later")]),
    ("stocks", "stockpay6", [(16.8, 23.6)], None, FORK, [(0.1, 6.6, "Pay $148 with 1.154517 {nvda} NVDAc · a <em>1inch Aqua maker</em> buys it")]),
    ("stocks", "stockpay6", [(27.4, 33.6)], None, FORK, [(0.1, 2.6, "Paid with stocks · Aubelle got USDC on Base"), (2.8, 3.3, "Aubelle: paid, confirmed by a <em>signed webhook</em>")]),
]

ORDER = ["home", "story", "protect", "settle", "gifts", "credit", "shop", "stocks", "tech"]
TAGS = {"home": "01 · Noren app", "story": "02 · Why", "protect": "03 · Protected payments", "settle": "04 · Refunded in days",
        "gifts": "05 · Secret Santa", "credit": "06 · Credit against stocks", "shop": "07 · Noren on the web",
        "stocks": "08 · Pay with stocks", "tech": "09 · Noren on Base"}
STORY_DUR = 22.5
TECH_DUR = 16.0

# Voice-over (Chatterbox, voice af_nova): (clip, scene, beat number within the scene, seconds after that beat starts).
# e1 is the same recording as s2 (the spine), closing the film.
VO_AT = [("p1", "home", 0, 0.6), ("s1", "story", None, 0.4), ("s2", "story", None, 14.4), ("d1", "protect", 1, 0.3), ("d2", "protect", 4, 0.2),
         ("d3", "settle", 0, 0.5), ("g2", "gifts", 0, 0.3), ("c1", "credit", 0, 0.3), ("w2", "shop", 0, 0.3), ("e1", "tech", None, 0.6)]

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
