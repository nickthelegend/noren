// A time-lock gift: claim it with the link's key, watch its live value, open it after the unlock date (the stock, or
// USDC for it: always USDC for a US claimant), or, as the giver, take back a gift nobody claimed.
import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Hex } from "viem";
import { Button, Card, Chip, ErrorBlock, Headline, KV, SheetHeader, Skeleton, StateBlock, Tag, Text, TxHash } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { color, gutter, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useWallet, explainError } from "../../src/wallet/WalletProvider";
import { useToast } from "../../src/ui/Toast";
import { claimGift, giftKey, giftStatus, openGift, readGift, refundUnclaimed, type Gift } from "../../src/chain/gifts";
import { decimalsOf, symOf, USDC } from "../../src/chain/onchain";
import { claimKeyFrom } from "../../src/lib/links";
import { countdown, day, short, units, usdc } from "../../src/lib/format";
import { geoCountry } from "../../src/state/region";

const ZERO = "0x0000000000000000000000000000000000000000";

export default function GiftScreen() {
  const { id, k } = useLocalSearchParams<{ id: string; k?: string }>();
  const router = useRouter();
  const app = useApp();
  const { oc, hold, cfgError } = app;
  const { address, createTestWallet } = useWallet();
  const toast = useToast();
  const [g, setG] = useState<Gift | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [tx, setTx] = useState<{ label: string; hash: Hex } | null>(null);
  const [us, setUs] = useState(false);
  const [asUsdc, setAsUsdc] = useState(false);
  const [now, setNow] = useState(Math.floor(Date.now() / 1000));
  const [key, setKey] = useState<Hex | null>(claimKeyFrom(k ?? ""));
  const gid = /^\d+$/.test(id ?? "") ? BigInt(id!) : null;

  const load = () => {
    if (!oc || gid === null) return;
    readGift(oc, gid)
      .then((x) => (setG(x), setErr(null)))
      .catch((e) => setErr(explainError(e)));
  };
  useEffect(load, [oc, gid, app.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    geoCountry().then((c) => {
      if (c === "US") (setUs(true), setAsUsdc(true));
    });
    if (!key && gid !== null) giftKey(gid).then((x) => x && setKey(x));
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (label: string, f: () => Promise<Hex>) => {
    setBusy(label);
    try {
      const h = await f();
      setTx({ label, hash: h });
      toast({ kind: "ok", text: `${label}: done`, tx: h });
      app.refresh();
      load();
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
  const worth6 = g ? (isStock ? (price8 !== null ? (g.value * price8) / 10n ** 10n : null) : g.value) : null;
  const mine = !!g && !!me && g.recipient.toLowerCase() === me;
  const unclaimed = !!g && g.recipient === ZERO;
  const giver = !!g && !!me && g.giver.toLowerCase() === me;
  // Stock sold to an Aqua maker for USDC: accept up to 3% below the Chainlink value.
  const minUsdcOut = worth6 !== null ? (worth6 * 97n) / 100n : null;

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title={gid !== null ? `Gift #${gid}` : "Gift"} sub="Base · fork" onClose={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }}>
        {gid === null ? <ErrorBlock message="This gift link is incomplete." /> : null}
        {cfgError ? <ErrorBlock message={cfgError} /> : null}
        {err ? <ErrorBlock message={err} onRetry={load} /> : null}
        {!address ? (
          <View style={{ gap: 12 }}>
            <Headline parts={["Someone sent you a ", "gift", "."]} size={28} />
            <Button title="Create test wallet to claim" kind="kaki" onPress={() => createTestWallet().catch((e) => toast({ kind: "error", text: explainError(e) }))} />
          </View>
        ) : !g && !err ? (
          <Card>
            <Skeleton rows={3} />
          </Card>
        ) : g ? (
          <>
            <View style={[s.hero, shadow.float]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Mark id={sym} size={40} />
                <View style={{ flex: 1 }}>
                  <Text weight="bold" size={26} color="#fbf8f1" mono>
                    {units(g.value || g.amount, dec, 4)} {sym}
                  </Text>
                  <Text size={13} color="rgba(251,248,241,0.72)">
                    {worth6 !== null ? `worth $${usdc(worth6)} now` : "live value loading…"}
                  </Text>
                </View>
              </View>
              <View style={s.lockRow}>
                <Text size={13} weight="bold" color="rgba(251,248,241,0.72)">
                  {now < g.unlockAt ? "Opens in" : "Opened on"}
                </Text>
                <Text size={18} weight="bold" color="#fbf8f1">
                  {now < g.unlockAt ? countdown(g.unlockAt, now) : day(g.unlockAt)}
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
              <Tag label={giftStatus(g, now)} tone={g.opened ? "ok" : g.refunded ? "muted" : "ai"} />
              {!isStock ? <Tag label="Earning Aave interest (variable)" tone="ok" /> : null}
            </View>
            <Card>
              <KV k="From" v={short(g.giver, 6)} mono />
              <KV k="Opens" v={day(g.unlockAt)} />
              <KV k="Claim by" v={day(g.claimBy)} />
              <KV k="For" v={unclaimed ? "whoever has the link" : mine ? "you" : short(g.recipient, 6)} />
            </Card>

            {unclaimed && !giver ? (
              key ? (
                <Button title="Claim this gift" kind="kaki" icon="gift-outline" loading={busy === "Claim"} disabled={!!busy || now > g.claimBy} hint="The claim date has passed." onPress={() => run("Claim", () => claimGift(oc!, g.id, key))} />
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
                  title={now < g.unlockAt ? `Opens in ${countdown(g.unlockAt, now)}` : "Open the gift"}
                  kind="kaki"
                  icon="sparkles-outline"
                  loading={busy === "Open"}
                  disabled={!!busy || now < g.unlockAt || (isStock && asUsdc && minUsdcOut === null)}
                  onPress={() => run("Open", () => openGift(oc!, g.id, isStock && asUsdc, isStock && asUsdc ? minUsdcOut! : 0n))}
                />
              </View>
            ) : null}

            {giver && unclaimed && !g.refunded ? (
              <Button title={now > g.claimBy ? "Take it back" : `Unclaimed: back to you after ${day(g.claimBy)}`} kind="paper" icon="return-down-back-outline" loading={busy === "Take back"} disabled={!!busy || now <= g.claimBy} onPress={() => run("Take back", () => refundUnclaimed(oc!, g.id))} />
            ) : null}
            {tx ? <TxHash hash={tx.hash} label={tx.label} /> : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  hero: { backgroundColor: color.ai, borderRadius: radius.card, padding: 20, gap: 16 },
  lockRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: 14, borderTopWidth: 1, borderTopColor: "rgba(251,248,241,0.14)" },
});
