// A group stocking: the pot so far, who chipped in (ChippedIn events), chip in, and after the close time anyone
// closes it: the pot buys the stock for the recipient. The unwrap animation plays only after the close succeeded.
import React, { useEffect, useState } from "react";
import { ScrollView, Share, StyleSheet, Switch, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Hex } from "viem";
import { Button, Card, Chip, ErrorBlock, Field, IconWell, KV, Row, SectionTitle, SheetHeader, Skeleton, StateBlock, Text, TxHash, tap } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Art } from "../../src/ui/Art";
import { UnwrapReveal } from "../../src/ui/Unwrap";
import { color, gutter, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { useToast } from "../../src/ui/Toast";
import { useWallet, explainError } from "../../src/wallet/WalletProvider";
import { chipIn, closeStocking, readStocking, setStockingWantsUsdc, stockingChips, stockingResult, type Stocking } from "../../src/chain/gifts";
import { decimalsOf, symOf } from "../../src/chain/onchain";
import { countdown, day, parseAmount, short, units, usdc } from "../../src/lib/format";
import { stockingLink } from "../../src/lib/links";
import { geoCountry } from "../../src/state/region";

export default function StockingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const app = useApp();
  const { oc, hold } = app;
  const { address, nameOf, createTestWallet } = useWallet();
  const toast = useToast();
  const now = useChainNow();
  const sid = /^\d+$/.test(id ?? "") ? BigInt(id!) : null;
  const [k, setK] = useState<Stocking | null>(null);
  const [chips, setChips] = useState<{ from: string; amount: bigint; tx: Hex }[] | null>(null);
  const [result, setResult] = useState<{ token: string; amount: bigint; total: bigint; tx: Hex } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [amt, setAmt] = useState("10");
  const [busy, setBusy] = useState<string | null>(null);
  const [tx, setTx] = useState<{ label: string; hash: Hex } | null>(null);
  const [reveal, setReveal] = useState<{ amount: string; tx: Hex } | null>(null);
  const [us, setUs] = useState(false);

  const load = async () => {
    if (!oc || sid === null) return;
    try {
      const x = await readStocking(oc, sid);
      setK(x);
      setChips(await stockingChips(oc, sid));
      const r = x.closed ? await stockingResult(oc, sid) : null;
      setResult(r);
      setErr(null);
      return r;
    } catch (e) {
      setErr(explainError(e));
      return null;
    }
  };
  useEffect(() => {
    load();
  }, [oc, sid, app.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    geoCountry().then((c) => setUs(c === "US"));
  }, []);

  const run = async (label: string, f: () => Promise<Hex>, after?: (h: Hex) => Promise<void> | void) => {
    setBusy(label);
    try {
      const h = await f();
      setTx({ label, hash: h });
      app.refresh();
      const r = await load();
      if (after) await after(h);
      else toast({ kind: "ok", text: `${label}: done`, tx: h });
      void r;
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  };

  const amount = parseAmount(amt || "", 6);
  const enough = !!amount && hold !== null && hold.usdc >= amount;
  const recipient = !!k && !!address && k.recipient.toLowerCase() === address.toLowerCase();
  const open = !!k && !k.closed && now < k.closesAt;
  const link = sid !== null ? stockingLink(sid) : null;

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title={sid !== null ? `Stocking #${sid}` : "Stocking"} sub="Group gift · Base fork" onClose={() => (router.canGoBack() ? router.back() : router.replace("/(tabs)/gifts"))} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {sid === null ? <ErrorBlock message="This stocking link is incomplete." /> : null}
        {err ? <ErrorBlock message={err} onRetry={load} /> : null}
        {!address ? (
          <Button title="Create test wallet" kind="kaki" onPress={() => createTestWallet().catch((e) => toast({ kind: "error", text: explainError(e) }))} />
        ) : !k && !err ? (
          <Card>
            <Skeleton rows={4} />
          </Card>
        ) : k ? (
          <>
            <View style={[s.hero, shadow.float]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text size={13} weight="bold" color="rgba(251,248,241,0.72)">
                    For {nameOf(k.recipient) ?? short(k.recipient, 6)}
                  </Text>
                  <Text weight="bold" size={38} mono color="#fbf8f1">
                    ${usdc(k.total)}
                  </Text>
                  <Text size={13} color="rgba(251,248,241,0.72)">
                    {k.chippers.length} chipped in · buys {k.wantsUsdc ? "USDC (recipient's choice)" : symOf(k.token)}
                  </Text>
                </View>
                <Art name="stocking" size={84} />
              </View>
              <View style={s.heroRow}>
                <Mark id={symOf(k.token)} size={28} />
                <Text size={15} weight="bold" color="#fbf8f1" style={{ flex: 1 }}>
                  {k.closed ? "Closed" : now < k.closesAt ? `Closes in ${countdown(k.closesAt, now)}` : "Ready to close"}
                </Text>
                <Text size={13} color="rgba(251,248,241,0.72)">
                  {day(k.closesAt)}
                </Text>
              </View>
            </View>

            {result ? (
              <StateBlock icon="gift-outline" title={`Delivered ${units(result.amount, decimalsOf(result.token), 4)} ${symOf(result.token)}`} body={`From a $${usdc(result.total)} pot · tx ${short(result.tx, 8)}`} />
            ) : null}

            {open ? (
              <Card style={{ gap: 10 }}>
                <Text weight="bold" size={16}>
                  Chip in
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {["5", "10", "25"].map((v) => (
                    <Chip key={v} label={`$${v}`} active={amt === v} onPress={() => setAmt(v)} />
                  ))}
                </View>
                <Field label="USDC" value={amt} onChangeText={(t) => setAmt(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" style={{ fontFamily: "SpaceMono_400Regular" }} />
                <KV k="Your USDC" v={hold ? usdc(hold.usdc) : "…"} mono />
                <Button title={amount ? `Chip in $${usdc(amount)}` : "Chip in"} kind="kaki" icon="add-circle-outline" loading={busy === "Chipped in"} disabled={!!busy || !enough} hint={!amount ? "Enter an amount." : "Not enough USDC."} onPress={() => run("Chipped in", () => chipIn(oc!, k.id, amount!))} />
              </Card>
            ) : null}

            {recipient && !k.closed ? (
              <Card>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}>
                  <View style={{ flex: 1 }}>
                    <Text weight="bold" size={15}>
                      Take it as USDC
                    </Text>
                    <Text size={13} color={color.faint}>
                      {us ? "Required in the US" : `Instead of ${symOf(k.token)}`}
                    </Text>
                  </View>
                  <Switch
                    value={k.wantsUsdc}
                    disabled={!!busy}
                    onValueChange={(v) => {
                      tap();
                      run("USDC preference", () => setStockingWantsUsdc(oc!, k.id, v));
                    }}
                    trackColor={{ false: color.box2, true: color.ai }}
                    thumbColor="#fffdf8"
                    accessibilityLabel="Take it as USDC"
                  />
                </View>
              </Card>
            ) : null}

            {!k.closed ? (
              <Button
                title={now < k.closesAt ? `Close in ${countdown(k.closesAt, now)}` : "Close and deliver"}
                icon="gift-outline"
                loading={busy === "Closed"}
                disabled={!!busy || now < k.closesAt}
                onPress={() =>
                  run("Closed", () => closeStocking(oc!, k.id), async (h) => {
                    const r = await stockingResult(oc!, k.id);
                    setReveal({ amount: r ? `${units(r.amount, decimalsOf(r.token), 4)} ${symOf(r.token)}` : `$${usdc(k.total)}`, tx: h });
                  })
                }
              />
            ) : null}
            {link && !k.closed ? <Button title="Share" kind="paper" icon="share-outline" onPress={() => Share.share({ message: `Chip in to a Noren stocking for ${short(k.recipient, 6)}: ${link}` })} /> : null}
            {tx ? <TxHash hash={tx.hash} label={tx.label} /> : null}

            <SectionTitle title="Chipped in" />
            {!chips ? (
              <Card>
                <Skeleton rows={2} />
              </Card>
            ) : !chips.length ? (
              <StateBlock icon="people-outline" title="Nobody yet" />
            ) : (
              <Card style={{ paddingVertical: 4 }}>
                {chips.map((c) => (
                  <Row key={c.tx + c.from} icon={<IconWell icon="person-outline" tone={c.from.toLowerCase() === address.toLowerCase() ? "kaki" : "ai"} />} title={nameOf(c.from) ?? short(c.from, 6)} meta={`tx ${short(c.tx, 6)}`} right={`$${usdc(c.amount)}`} monoRight />
                ))}
              </Card>
            )}
          </>
        ) : null}
      </ScrollView>
      {reveal ? <UnwrapReveal title="Stocking delivered" amount={reveal.amount} sub={k ? `to ${nameOf(k.recipient) ?? short(k.recipient, 6)}` : undefined} tx={reveal.tx} onDone={() => setReveal(null)} /> : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  hero: { backgroundColor: color.ai, borderRadius: radius.card, padding: 20, gap: 14 },
  heroRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 14, borderTopWidth: 1, borderTopColor: "rgba(251,248,241,0.14)" },
});
