// Create a market-lock gift: it opens when a stock's Chainlink price crosses a line ("opens when Tesla closes above
// $500", "if NVIDIA drops 20%"), never on a frozen feed. Unopened by the deadline, it returns to the giver.
import React, { useEffect, useState } from "react";
import { ScrollView, Share, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import type { Address } from "viem";
import { Button, Card, Chip, ErrorBlock, Field, KV, Segmented, SheetHeader, StateBlock, Text, TxHash } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Art } from "../../src/ui/Art";
import { ShareCard, useShareCard } from "../../src/ui/ShareCard";
import { color, gutter, radius } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { useToast } from "../../src/ui/Toast";
import { explainError } from "../../src/wallet/WalletProvider";
import { giftMarketLock, giftsDeployed } from "../../src/chain/gifts";
import { STOCKS, STOCK_DECIMALS, USDC } from "../../src/chain/onchain";
import { giftLink } from "../../src/lib/links";
import { day, parseAmount, units, usd8, usdc } from "../../src/lib/format";
import { distancePercent } from "../../src/lib/gifts";

const DEADLINES = [
  { k: "1 month", s: 30 * 86400 },
  { k: "3 months", s: 91 * 86400 },
  { k: "1 year", s: 365 * 86400 },
];

export default function NewMarketGift() {
  const router = useRouter();
  const app = useApp();
  const { oc, hold } = app;
  const toast = useToast();
  const now = useChainNow(5000);
  const card = useShareCard();
  const [sym, setSym] = useState("USDC");
  const [text, setText] = useState("");
  const [watch, setWatch] = useState(STOCKS[0].sym);
  const [dir, setDir] = useState<"above" | "below">("above");
  const [line, setLine] = useState("");
  const [deadline, setDeadline] = useState(DEADLINES[1].s);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ url: string; hash: string; label: string; sym: string; cond: string; claimBy: number } | null>(null);

  const stock = hold?.stocks.find((x) => x.sym === sym);
  const token: Address = sym === "USDC" ? USDC : stock?.token ?? USDC;
  const dec = sym === "USDC" ? 6 : STOCK_DECIMALS;
  const amount = parseAmount(text || "", dec);
  const bal = sym === "USDC" ? hold?.usdc ?? null : stock?.balance ?? null;
  const enough = !!amount && bal !== null && bal >= amount;
  const asset = hold?.stocks.find((x) => x.sym === watch) ?? null;
  const threshold8 = parseAmount(line || "", 8);
  const cond = `${watch} ${dir === "above" ? "≥" : "≤"} $${threshold8 ? usd8(threshold8) : "…"}`;

  // Start the line 10% from today's Chainlink price in the chosen direction.
  useEffect(() => {
    if (!asset?.price8) return;
    const p = Number(asset.price8) / 1e8;
    setLine((dir === "above" ? p * 1.1 : p * 0.9).toFixed(2));
  }, [watch, dir, asset?.price8 ? 1 : 0]); // eslint-disable-line react-hooks/exhaustive-deps

  async function create() {
    if (!oc || !amount || !asset || !threshold8) return;
    setBusy(true);
    try {
      const claimBy = now + deadline;
      const r = await giftMarketLock(oc, { token, amount, asset: asset.token, above: dir === "above", thresholdUsd8: threshold8, claimBy });
      setMade({ url: giftLink(r.id, r.key), hash: r.hash, label: `${units(amount, dec, 6)} ${sym}`, sym, cond: `opens when ${cond}`, claimBy });
      app.refresh();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(false);
    }
  }

  if (made)
    return (
      <SafeAreaView style={s.root} edges={["top", "bottom"]}>
        <SheetHeader title="Gift ready" onClose={() => router.back()} />
        <ScrollView contentContainerStyle={{ padding: gutter, alignItems: "center", gap: 14 }}>
          <Art name="market-lock" size={120} />
          <Text weight="bold" size={34} mono>
            {made.label}
          </Text>
          <Text size={15} weight="bold" color={color.kakiInk}>
            {made.cond}
          </Text>
          <View style={s.qr}>
            <QRCode value={made.url} size={190} color={color.ai} backgroundColor="#fffdf8" />
          </View>
          <StateBlock tone="warn" icon="key-outline" title="Whoever has this link can claim it" body={`Unopened by ${day(made.claimBy)}, it comes back to you.`} />
          <View style={{ alignSelf: "stretch" }}>
            <TxHash hash={made.hash} label="Gift" />
          </View>
        </ScrollView>
        <View style={{ padding: gutter, gap: 10 }}>
          <Button title="Share image" kind="paper" icon="image-outline" onPress={() => card.share().catch((e) => toast({ kind: "error", text: explainError(e) }))} />
          <Button title="Copy link" kind="paper" icon="copy-outline" onPress={() => Clipboard.setStringAsync(made.url).then(() => toast({ kind: "ok", text: "Gift link copied" }))} />
          <Button title="Share link" kind="kaki" icon="share-outline" onPress={() => Share.share({ message: `A gift for you on Noren: ${made.label}, ${made.cond}. ${made.url}` })} />
        </View>
        <ShareCard ref={card.ref} data={{ art: "market-lock", amount: made.label, sym: made.sym, headline: "A gift for you on Noren", line: made.cond, link: made.url }} />
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title="Market-lock gift" sub="Base · fork" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {!giftsDeployed(oc) ? <ErrorBlock message="Setup required: NorenGifts not deployed (config.credit.gifts is missing from the Noren server's /config)" /> : null}
        <Text weight="bold" size={15}>
          Gift
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip label="USDC" active={sym === "USDC"} onPress={() => setSym("USDC")} icon={<Mark id="USDC" size={22} />} />
          {(hold?.stocks ?? []).filter((x) => x.balance > 0n).map((x) => (
            <Chip key={x.sym} label={x.sym} active={sym === x.sym} onPress={() => setSym(x.sym)} icon={<Mark id={x.sym} size={22} />} />
          ))}
        </View>
        <Card style={{ gap: 8 }}>
          <Field label={`Amount (${sym})`} value={text} onChangeText={(t) => setText(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" placeholder={sym === "USDC" ? "25.00" : "0.1"} style={{ fontFamily: "SpaceMono_400Regular" }} />
          <KV k="You hold" v={bal === null ? "…" : `${units(bal, dec, 4)} ${sym}`} mono />
        </Card>

        <Text weight="bold" size={15}>
          Opens when
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {STOCKS.slice(0, 7).map((x) => (
            <Chip key={x.sym} label={x.sym} active={watch === x.sym} onPress={() => setWatch(x.sym)} icon={<Mark id={x.sym} size={22} />} />
          ))}
        </View>
        <Segmented<"above" | "below"> value={dir} onChange={setDir} options={[{ id: "above", label: "Rises to" }, { id: "below", label: "Drops to" }]} />
        <Card style={{ gap: 8 }}>
          <Field label="Price line (USD)" value={line} onChangeText={(t) => setLine(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" style={{ fontFamily: "SpaceMono_400Regular" }} />
          <KV k={`${watch} now (Chainlink)`} v={asset?.price8 ? `$${usd8(asset.price8)}` : "…"} />
          <KV k="Distance" v={asset?.price8 && threshold8 ? `${distancePercent(asset.price8, threshold8, dir === "above").toFixed(2)}%` : "–"} />
          <KV k="Frozen or paused feed" v="never opens" />
        </Card>

        <Text weight="bold" size={15}>
          Back to you if unopened after
        </Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {DEADLINES.map((d) => (
            <Chip key={d.k} label={d.k} active={deadline === d.s} onPress={() => setDeadline(d.s)} />
          ))}
        </View>
        <Button
          title={amount ? `Lock ${units(amount, dec, 6)} ${sym} · ${cond}` : "Lock the gift"}
          kind="kaki"
          icon="trending-up-outline"
          loading={busy}
          disabled={busy || !enough || !threshold8 || !asset || !giftsDeployed(oc)}
          hint={!amount ? "Enter an amount." : !enough ? `Not enough ${sym}.` : "Set a price line."}
          onPress={create}
        />
        {amount && sym === "USDC" ? (
          <Text size={12} color={color.faint} style={{ textAlign: "center" }}>
            USDC waits in Aave on Base · variable rate · {usdc(amount)} USDC principal
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  qr: { backgroundColor: "#fffdf8", padding: 16, borderRadius: radius.card, borderWidth: 1, borderColor: color.hairline },
});
