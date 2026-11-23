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

# Beats: (scene, take, [(in, out), ...], zoom, network, captions); captions = (seconds from the beat's start, duration, text)
BEATS = [
    # 01 the live landing, one slow scroll (no title card: the film opens on the product)
    ("intro", "landing4", [(0.0, 13.8)], None, SITE, [
        (0.2, 3.4, "Pay a shop in crypto: it sees <em>your whole wallet</em>"),
        (3.8, 3.2, "Spend your stocks? <em>Sell them first.</em>"),
        (7.4, 6.0, "Noren: stablecoins, stocks or credit — <em>privately</em>. Now on Base."),
    ]),
    # 02 Noren Merchant: the US check, sign-in, a store registered on Base, a link, API keys (secret redacted)
    ("merchant", "merchant3", [(0.8, 4.8)], None, FORK, [(0.1, 3.8, "Not for US users: every visitor confirms it once")]),
    ("merchant", "merchant3", [(6.4, 9.4)], None, FORK, [(0.1, 2.8, "Juhu Chai House signs in: Privy (email or wallet)")]),
    ("merchant", "merchant3", [(10.0, 13.4)], None, FORK, [(0.1, 3.2, "demo: an injected test wallet · SIWE, no transaction")]),
    ("merchant", "merchant3", [(13.6, 22.8)], None, FORK, [(0.1, 9.0, "Store registered on Base: <em>NorenCheckout.registerMerchant</em>")]),
    ("merchant", "merchant3", [(26.4, 29.6)], None, FORK, [(0.1, 3.0, "A payment link, priced in USDC")]),
    ("merchant", "merchant3", [(30.4, 34.0)], None, FORK, [(0.1, 3.4, "API keys: the secret is shown once <em>(redacted)</em>")]),
    # 03 Aubelle: a dress, the bag, Noren's checkout (the US check once), four ways to pay
    ("shop", "shop6", [(3.6, 15.2)], None, FORK, [(0.1, 4.0, "<em>Riya</em> shops at Aubelle, a demo boutique"), (4.3, 7.2, "Pick a dress · size S · add to bag")]),
    ("shop", "shop6", [(17.8, 23.4)], None, FORK, [(0.1, 5.4, "The bag → <em>Checkout with Noren</em>")]),
    ("shop", "shop6", [(27.2, 31.0)], None, FORK, [(0.1, 3.6, "Noren's checkout asks once: not a US person")]),
    ("shop", "shop6", [(34.8, 41.4)], None, FORK, [(0.1, 6.4, "Four ways to pay: private · USDC · <em>stocks</em> · later")]),
    # 04 pay with stocks: Coinbase tokenized NVDA at the Chainlink price, a 1inch Aqua maker pays Aubelle USDC
    ("stocks", "stockpay6", [(1.6, 9.0)], None, FORK, [(0.1, 7.2, "Every Coinbase stock you hold, and ETH, at its <em>Chainlink price</em>")]),
    ("stocks", "stockpay6", [(16.8, 23.6)], None, FORK, [(0.1, 6.6, "Pay $148 with 1.154517 {nvda} NVDAc · a <em>1inch Aqua maker</em> buys it")]),
    ("stocks", "stockpay6", [(27.4, 33.6)], None, FORK, [(0.1, 2.6, "Paid with stocks · Aubelle got USDC on Base"), (2.8, 3.3, "Aubelle: paid, confirmed by a <em>signed webhook</em>")]),
    # 05 the Noren app: one balance, then Earn (stock as 1inch Aqua liquidity)
    ("app", "homeb", [(2.0, 9.6)], None, FORK, [(0.1, 7.4, "One balance: private · public · <em>stocks on Base</em> · credit")]),
    ("app", "homeb", [(11.6, 25.8)], None, FORK, [(0.1, 5.0, "Earn: the nNVDA vault"), (5.2, 9.0, "<em>1inch Aqua maker</em>: backs loans · earns fees · runs liquidations")]),
    # 06 stocks -> credit, on the fork
    ("credit", "lockup7", [(9.6, 14.2)], None, FORK, [(0.1, 4.4, "Lock 1 {nvda} NVDAc into the Aqua pool")]),
    ("credit", "lockup7", [(17.0, 19.6), (21.8, 27.6)], None, FORK, [(0.1, 2.4, "Credit tab: the $0.00 on top is the line, not opened yet"), (2.7, 5.6, "Credit limit: $0 → <em>$83.21</em> (66%, weekend haircut)")]),
    ("credit", "lockup7", [(34.8, 39.0)], None, FORK, [(0.1, 4.0, "Lock 2 more {nvda} NVDAc")]),
    ("credit", "lockup7", [(42.0, 44.6), (46.8, 52.0)], None, FORK, [(0.1, 2.4, "Credit tab, from the top"), (2.7, 5.0, "Credit limit: $83.21 → <em>$249.62</em>: it grows with every share")]),
    ("credit", "verifyb", [(4.2, 13.0)], None, FORK, [(0.1, 3.6, "Raise it: <em>Verify with Coinbase</em> (EAS on Base)"), (3.9, 4.8, "This test wallet has no Coinbase Verification: the app says so")]),
    ("credit", "verifyb", [(13.0, 22.8)], None, FORK, [(0.1, 9.6, "Reclaim (zkTLS): a real request · waiting for the phone")]),
    ("credit", "lineb", [(5.6, 12.4), (46.6, 50.5)], None, FORK, [(0.1, 6.6, "Open a credit line with the nNVDA shares"), (6.9, 3.8, "cut: 34 s · <em>249.58 {usdc} USDC</em> line live on Base")]),
    ("credit", "payin3", [(2.0, 11.6), (17.8, 22.5)], None, FORK, [(0.1, 9.4, "Pay in 3: 24.00 {usdc} USDC from the credit line"), (9.7, 4.6, "cut: 6 s · paid on credit")]),
    ("credit", "credit4c", [(2.0, 8.2), (13.8, 19.5)], None, FORK, [(0.1, 6.0, "Pay later, privately: 20.00 {usdc} USDC"), (6.3, 5.4, "cut: 6 s · proof 1.75 s · your address in it: <em>none</em>")]),
    ("credit", "privcredit-m", [(1.2, 9.6)], None, FORK, [(0.1, 8.2, "Juhu Chai House: Customer: <em>Private</em>")]),
    ("credit", "repay3", [(3.2, 9.4)], None, FORK, [(0.1, 6.0, "Repay an installment: 14.67 {usdc} USDC")]),
    ("credit", "credit4d", [(3.8, 11.5)], None, FORK, [(0.1, 7.6, "3 real Aqua fills: nNVDA fees pay the line down by <em>4.71 {usdc}</em>")]),
    # 07 private by default, and the merchant's view
    ("private", "privpay6", [(0.6, 3.4), (8.8, 17.8)], None, FORK, [(0.1, 2.6, "The checkout opens on <em>Pay privately</em>"), (2.9, 8.9, "1 {usdc} USDC · proof 1.96 s on this device · payer in the tx: <em>none</em>")]),
    ("private", "paymentsb", [(1.6, 19.2)], None, FORK, [(0.1, 8.0, "Noren Merchant: every payment, each one USDC on Base"), (8.3, 9.2, "Balances: settled straight to the owner's wallet, no Noren custody")]),
    # 08 swap: the real Uniswap v4 quote next to Noren's Aqua maker
    ("swap", "swap3", [(2.6, 14.6)], None, FORK, [(0.1, 5.0, "Swap 0.5 {nvda} NVDAc: Uniswap v4 quoted first"), (5.3, 6.6, "Aqua maker 64.1 vs Uniswap's thin pool 0.57: <em>Aqua fills</em>")]),
]

ORDER = ["intro", "merchant", "shop", "stocks", "app", "credit", "private", "swap", "tech"]
TAGS = {"intro": "01 · Noren on Base", "merchant": "02 · Noren Merchant", "shop": "03 · Aubelle × Noren SDK", "stocks": "04 · Pay with stocks",
        "app": "05 · Noren app", "credit": "06 · Stocks → credit", "private": "07 · Private by default", "swap": "08 · Swap", "tech": "09 · Noren on Base"}
TECH_DUR = 16.0

# Voice-over (Chatterbox, voice af_nova): (clip, scene, beat number within the scene, seconds after that beat starts).
# A line may run past its beat; build.py refuses two lines that overlap.
VO_AT = [("b01", "intro", 0, 0.2), ("b02", "merchant", 0, 2.2), ("b03", "shop", 0, 0.3), ("b04", "stocks", 0, 0.3), ("b05", "app", 0, 0.3),
         ("b06", "credit", 0, 0.3), ("b07", "credit", 4, 0.3), ("b08", "credit", 6, 0.3), ("b09", "credit", 7, 0.3), ("b10", "credit", 8, 0.3),
         ("b11", "credit", 9, 0.4), ("b12", "credit", 10, 0.2), ("b13", "credit", 11, 0.2), ("b14", "private", 0, 0.3), ("b15", "private", 1, 0.4),
         ("b16", "swap", 0, 0.3), ("b17", "tech", 0, 0.4)]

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
    d = TECH_DUR if sc == "tech" else round(_sc_len[sc], 3)
    _starts[sc] = round(t, 3); SCENES.append((sc, round(t, 3), d, TAGS[sc], None if sc == "tech" else FORK)); t += d
TOTAL = round(t, 3)
_cur = dict(_starts)
_beat = {}
for sc, take, wins, zoom, net, caps in BEATS:
    t0 = _cur[sc]
    _beat.setdefault(sc, []).append(t0)
    for (a, b) in wins:
        SEGMENTS.append((sc, take, a, b, 1.0, zoom, net)); _cur[sc] += b - a
    CAPTIONS += [(round(t0 + r, 3), d, txt) for (r, d, txt) in caps]

VO = [(v, round((_beat[sc][n] if sc in _beat else _starts[sc]) + off, 2)) for v, sc, n, off in VO_AT]
OFFSET = {}
CARDS = {}
POPS = []

# Redaction boxes over the Noren Merchant secret key (merchant3 take), in take seconds and take pixels (1920x1080)
REDACT_TAKE = "merchant3"
REDACT = {"from": 29.9, "boxes": [(980, 424, 552, 62), (1262, 794, 214, 34)], "shift": [(29.9, 0)]}
