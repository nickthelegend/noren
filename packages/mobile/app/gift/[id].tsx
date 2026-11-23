// A gift (time-lock or market-lock): live value, what it has earned while waiting (Aave interest for USDC, dividends
// reinvested for a stock), the countdown or the market condition, a share image, then claim / open / take back.
// The unwrap animation plays only after the claim or open transaction succeeded.
import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { Hex } from "viem";
import { Button, Card, Chip, ErrorBlock, Headline, KV, SheetHeader, Skeleton, StateBlock, Tag, Text, TxHash } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Art } from "../../src/ui/Art";
import { UnwrapReveal } from "../../src/ui/Unwrap";
import { ShareCard, useShareCard } from "../../src/ui/ShareCard";
import { color, gutter, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { useGiftEarnings } from "../../src/state/useGiftEarnings";
import { useWallet, explainError } from "../../src/wallet/WalletProvider";
import { useToast } from "../../src/ui/Toast";
import { claimGift, giftKey, giftStatus, marketCondition, marketLockOf, openGift, readGift, refundUnclaimed, type Gift, type MarketLock } from "../../src/chain/gifts";
import { decimalsOf, symOf, USDC } from "../../src/chain/onchain";
import { claimKeyFrom, giftLink } from "../../src/lib/links";
import { countdown, day, short, units, usd8, usdc, usdcFine } from "../../src/lib/format";
import { distancePercent, fmtGain } from "../../src/lib/gifts";
import { geoCountry } from "../../src/state/region";

const ZERO = "0x0000000000000000000000000000000000000000";

export default function GiftScreen() {
  const { id, k } = useLocalSearchParams<{ id: string; k?: string }>();
  const router = useRouter();
  const app = useApp();
  const { oc, hold, cfgError } = app;
  const { address, createTestWallet, nameOf } = useWallet();
  const toast = useToast();
  const now = useChainNow();
  const [g, setG] = useState<Gift | null>(null);
  const [market, setMarket] = useState<MarketLock | null | undefined>(undefined);
  const [cond, setCond] = useState<"met" | "not met" | "frozen" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tx, setTx] = useState<{ label: string; hash: Hex } | null>(null);
  const [reveal, setReveal] = useState<{ title: string; amount: string; sub?: string; tx: Hex } | null>(null);
  const [us, setUs] = useState(false);
  const [asUsdc, setAsUsdc] = useState(false);
  const [key, setKey] = useState<Hex | null>(claimKeyFrom(k ?? ""));
  const gid = /^\d+$/.test(id ?? "") ? BigInt(id!) : null;
  const { earnings, error: earnErr } = useGiftEarnings(g);
  const card = useShareCard();

  const load = async () => {
    if (!oc || gid === null) return;
    try {
      const x = await readGift(oc, gid);
      setG(x);
      const m = await marketLockOf(oc, gid);
      setMarket(m);
      setCond(m ? await marketCondition(oc, gid) : null);
      setErr(null);
    } catch (e) {
      setErr(explainError(e));
    }
  };
  useEffect(() => {
    load();
  }, [oc, gid, app.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    geoCountry().then((c) => {
      if (c === "US") (setUs(true), setAsUsdc(true));
    });
    if (!key && gid !== null) giftKey(gid).then((x) => x && setKey(x));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Runs a NorenGifts call; `send` resolves only after a success receipt, so `after` (the animation) follows success. */
  const run = async (label: string, f: () => Promise<Hex>, after?: (h: Hex) => void) => {
    setBusy(label);
    try {
      const h = await f();
      setTx({ label, hash: h });
      app.refresh();
      await load();
      if (after) after(h);
      else toast({ kind: "ok", text: `${label}: done`, tx: h });
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  };

  const me = address?.toLowerCase();
  const sym = g ? symOf(g.token) : "";
  const dec = g ? decimalsOf(g.token) : 6;
  const isStock = !!g && g.token.toLowerCase() !== USDC.toLowerCase();
  const price8 = isStock ? hold?.stocks.find((x) => x.token.toLowerCase() === g!.token.toLowerCase())?.price8 ?? null : null;
  const units_ = g ? (g.opened || g.refunded ? g.amount : g.value || g.amount) : 0n;
  const worth6 = g ? (isStock ? (price8 !== null ? (units_ * price8) / 10n ** 10n : null) : units_) : null;
  const mine = !!g && !!me && g.recipient.toLowerCase() === me;
  const unclaimed = !!g && g.recipient === ZERO;
  const giver = !!g && !!me && g.giver.toLowerCase() === me;
  const minUsdcOut = worth6 !== null ? (worth6 * 97n) / 100n : null;
  const assetPrice8 = market ? hold?.stocks.find((x) => x.token.toLowerCase() === market.asset.toLowerCase())?.price8 ?? null : null;
  const locked = !!g && (market ? cond !== "met" : now < g.unlockAt);
  const amountLabel = g ? `${units(units_, dec, 4)} ${sym}` : "";
  const opensLine = !g ? "" : market ? `opens when ${symOf(market.asset)} ${market.above ? "≥" : "≤"} $${usd8(market.thresholdUsd8)}` : now < g.unlockAt ? `opens ${day(g.unlockAt)}` : `opened ${day(g.unlockAt)}`;
  const link = g && key && unclaimed ? giftLink(g.id, key) : null;

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title={gid !== null ? `Gift #${gid}` : "Gift"} sub={market ? "Market-lock · Base fork" : "Time-lock · Base fork"} onClose={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }}>
        {gid === null ? <ErrorBlock message="This gift link is incomplete." /> : null}
        {cfgError ? <ErrorBlock message={cfgError} /> : null}
        {err ? <ErrorBlock message={err} onRetry={load} /> : null}
        {!address ? (
          <View style={{ gap: 12, alignItems: "center" }}>
            <Art name="gift-box" size={150} />
            <Headline parts={["Someone sent you a ", "gift", "."]} size={28} center />
            <Button title="Create test wallet to claim" kind="kaki" style={{ alignSelf: "stretch" }} onPress={() => createTestWallet().catch((e) => toast({ kind: "error", text: explainError(e) }))} />
          </View>
        ) : !g && !err ? (
          <Card>
            <Skeleton rows={4} />
          </Card>
        ) : g ? (
          <>
            <View style={[s.hero, shadow.float]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Mark id={sym} size={44} />
                <View style={{ flex: 1 }}>
                  <Text weight="bold" size={26} color="#fbf8f1" mono numberOfLines={1} adjustsFontSizeToFit>
                    {amountLabel}
                  </Text>
                  <Text size={13} color="rgba(251,248,241,0.72)">
                    {worth6 !== null ? `worth $${usdc(worth6)} now` : "live value loading…"}
                  </Text>
                </View>
                <Art name={market ? "market-lock" : "time-lock"} size={64} />
              </View>
              <View style={s.heroRow}>
                <View style={{ flex: 1 }}>
                  <Text size={12} weight="bold" color="rgba(251,248,241,0.66)">
                    {isStock ? "Dividends reinvested" : "Interest earned · variable rate"}
                  </Text>
                  <Text size={16} weight="bold" mono color="#fbf8f1">
                    {earnings?.kind === "interest" ? `+${usdcFine(earnings.amount)} USDC` : earnings?.kind === "dividends" ? fmtGain(earnings.pct) : earnings?.kind === "none" ? "–" : earnErr ? "unavailable" : "…"}
                  </Text>
                </View>
                <View style={{ flex: 1, alignItems: "flex-end" }}>
                  <Text size={12} weight="bold" color="rgba(251,248,241,0.66)">
                    {market ? "Opens on" : now < g.unlockAt ? "Opens in" : "Unlocked"}
                  </Text>
                  <Text size={16} weight="bold" color="#fbf8f1" numberOfLines={1}>
                    {market ? (cond === "met" ? "price crossed" : cond === "frozen" ? "feed paused" : "a price cross") : now < g.unlockAt ? countdown(g.unlockAt, now) : day(g.unlockAt)}
                  </Text>
                </View>
              </View>
            </View>

            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
              <Tag label={giftStatus(g, now)} tone={g.opened ? "ok" : g.refunded ? "muted" : "ai"} />
              {!isStock && !g.opened && !g.refunded ? <Tag label="Aave on Base · variable rate" tone="ok" /> : null}
              {isStock ? <Tag label="B20 multiplier" /> : null}
            </View>

            {market ? (
              <Card>
                <Text weight="bold" size={16} style={{ marginBottom: 4 }}>
                  Market condition
                </Text>
                <KV k="Opens when" v={`${symOf(market.asset)} ${market.above ? "at or above" : "at or below"} $${usd8(market.thresholdUsd8)}`} />
                <KV k={`${symOf(market.asset)} now (Chainlink)`} v={assetPrice8 !== null ? `$${usd8(assetPrice8)}` : "…"} />
                {assetPrice8 !== null && cond !== "met" ? <KV k="Still to move" v={`${distancePercent(assetPrice8, market.thresholdUsd8, market.above).toFixed(2)}%`} /> : null}
                {cond === "frozen" ? (
                  <View style={{ marginTop: 8 }}>
                    <StateBlock tone="warn" icon="pause-circle-outline" title="Price feed paused or stale — it can't open now" body="NorenGifts never opens on a frozen price." />
                  </View>
                ) : (
                  <KV k="Condition" v={cond === "met" ? "Met" : cond === "not met" ? "Not met yet" : "…"} tone={cond === "met" ? color.ok : color.kakiInk} />
                )}
              </Card>
            ) : null}

            <Card>
              <KV k="From" v={nameOf(g.giver) ?? short(g.giver, 6)} mono={!nameOf(g.giver)} />
              {!market ? <KV k="Opens" v={day(g.unlockAt)} /> : null}
              <KV k={market ? "Deadline" : "Claim by"} v={day(g.claimBy)} />
              <KV k="For" v={unclaimed ? "whoever has the link" : mine ? "you" : nameOf(g.recipient) ?? short(g.recipient, 6)} />
            </Card>

            {unclaimed && !giver ? (
              key ? (
                <Button
                  title="Claim this gift"
                  kind="kaki"
                  icon="gift-outline"
                  loading={busy === "Claim"}
                  disabled={!!busy || now > g.claimBy}
                  hint="The claim date has passed."
                  onPress={() => run("Claim", () => claimGift(oc!, g.id, key), (h) => setReveal({ title: "It's yours", amount: amountLabel, sub: opensLine, tx: h }))}
                />
              ) : (
                <StateBlock tone="warn" icon="key-outline" title="This link has no claim key" body="Open the full gift link you were sent." />
              )
            ) : null}

            {mine && !g.opened && !g.refunded ? (
              <View style={{ gap: 10 }}>
                {isStock ? (
                  us ? (
                    <StateBlock icon="globe-outline" title="You'll receive USDC" body="Stocks aren't offered to US persons, so this gift opens as USDC." />
                  ) : (
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Chip label={`Take ${sym}`} active={!asUsdc} onPress={() => setAsUsdc(false)} />
                      <Chip label="Take USDC" active={asUsdc} onPress={() => setAsUsdc(true)} />
                    </View>
                  )
                ) : null}
                <Button
                  title={!locked ? "Open the gift" : market ? (cond === "frozen" ? "Can't open on a paused feed" : "Opens when the price crosses") : `Opens in ${countdown(g.unlockAt, now)}`}
                  kind="kaki"
                  icon="sparkles-outline"
                  loading={busy === "Open"}
                  disabled={!!busy || locked || (isStock && asUsdc && minUsdcOut === null)}
                  onPress={() =>
                    run(
                      "Open",
                      () => openGift(oc!, g.id, isStock && asUsdc, isStock && asUsdc ? minUsdcOut! : 0n),
                      (h) => setReveal({ title: "Unwrapped", amount: isStock && asUsdc && worth6 !== null ? `≈ ${usdc(worth6)} USDC` : amountLabel, sub: isStock && !asUsdc ? "now in your wallet on Base" : "USDC in your wallet on Base", tx: h }),
                    )
                  }
                />
              </View>
            ) : null}

            {giver && unclaimed && !g.refunded ? (
              <Button title={now > g.claimBy ? "Take it back" : `Unclaimed: back to you after ${day(g.claimBy)}`} kind="paper" icon="return-down-back-outline" loading={busy === "Take back"} disabled={!!busy || now <= g.claimBy} onPress={() => run("Take back", () => refundUnclaimed(oc!, g.id))} />
            ) : null}

            {!g.opened && !g.refunded ? (
              <Button
                title="Share image"
                kind="paper"
                icon="image-outline"
                onPress={() => card.share().catch((e) => toast({ kind: "error", text: explainError(e) }))}
              />
            ) : null}
            {tx ? <TxHash hash={tx.hash} label={tx.label} /> : null}
            <View style={s.foot}>
              <Ionicons name="return-down-back-outline" size={16} color={color.faint} />
              <Text size={12} color={color.faint} style={{ flex: 1 }}>
                Unclaimed by {day(g.claimBy)}, it returns to the giver.
              </Text>
            </View>
            <ShareCard
              ref={card.ref}
              data={{ art: market ? "market-lock" : "gift-box", amount: amountLabel, sym, headline: "A gift for you on Noren", line: opensLine, link }}
            />
          </>
        ) : null}
      </ScrollView>
      {reveal ? <UnwrapReveal title={reveal.title} amount={reveal.amount} sub={reveal.sub} tx={reveal.tx} onDone={() => setReveal(null)} /> : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  hero: { backgroundColor: color.ai, borderRadius: radius.card, padding: 20, gap: 16 },
  heroRow: { flexDirection: "row", gap: 12, paddingTop: 14, borderTopWidth: 1, borderTopColor: "rgba(251,248,241,0.14)" },
  foot: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
});
