import React, { useState } from "react";
import { Pressable, ScrollView, Share, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";
import type { Address } from "viem";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Chip, ErrorBlock, Field, KV, SheetHeader, StateBlock, Text, TxHash } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Art } from "../../src/ui/Art";
import { ShareCard, useShareCard } from "../../src/ui/ShareCard";
import { color, gutter, radius } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useToast } from "../../src/ui/Toast";
import { explainError } from "../../src/wallet/WalletProvider";
import { giftTimeLock, giftsDeployed } from "../../src/chain/gifts";
import { STOCK_DECIMALS, USDC } from "../../src/chain/onchain";
import { giftLink } from "../../src/lib/links";
import { day, parseAmount, units, usd8, usdc } from "../../src/lib/format";

const OPENS = [
  { k: "1 week", s: 7 * 86400 },
  { k: "1 month", s: 30 * 86400 },
  { k: "6 months", s: 182 * 86400 },
  { k: "1 year", s: 365 * 86400 },
];
/** How long after the unlock date the link can still be claimed before the gift returns to the giver. */
const CLAIM_GRACE_S = 30 * 86400;

export default function NewGift() {
  const router = useRouter();
  const app = useApp();
  const { oc, hold } = app;
  const toast = useToast();
  const [sym, setSym] = useState("USDC");
  const [text, setText] = useState("");
  const [opens, setOpens] = useState(OPENS[1].s);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ url: string; hash: string; unlockAt: number; claimBy: number; label: string; sym: string } | null>(null);
  const card = useShareCard();
  const stock = hold?.stocks.find((x) => x.sym === sym);
  const token: Address = sym === "USDC" ? USDC : stock?.token ?? USDC;
  const dec = sym === "USDC" ? 6 : STOCK_DECIMALS;
  const amount = parseAmount(text || "", dec);
  const bal = sym === "USDC" ? hold?.usdc ?? null : stock?.balance ?? null;
  const enough = !!amount && bal !== null && bal >= amount;
  const value6 = amount ? (sym === "USDC" ? amount : stock ? (amount * stock.price8) / 10n ** 10n : null) : null;

  async function create() {
    if (!oc || !amount) return;
    setBusy(true);
    try {
      const unlockAt = Math.floor(Date.now() / 1000) + opens;
      const claimBy = unlockAt + CLAIM_GRACE_S;
      const r = await giftTimeLock(oc, { token, amount, unlockAt, claimBy });
      setMade({ url: giftLink(r.id, r.key), hash: r.hash, unlockAt, claimBy, label: `${units(amount, dec, 6)} ${sym}`, sym });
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
          <Art name="gift-box" size={120} />
          <Text weight="bold" size={36} mono>
            {made.label}
          </Text>
          <Text size={14} color={color.dim}>
            Opens {day(made.unlockAt)} · claim by {day(made.claimBy)}
          </Text>
          <View style={s.qr}>
            <QRCode value={made.url} size={200} color={color.ai} backgroundColor="#fffdf8" />
          </View>
          <StateBlock tone="warn" icon="key-outline" title="Whoever has this link can claim it" body="Unclaimed by the claim date, it comes back to you." />
          <View style={{ alignSelf: "stretch" }}>
            <TxHash hash={made.hash} label="Gift" />
          </View>
        </ScrollView>
        <View style={{ padding: gutter, gap: 10 }}>
          <Button title="Share image" kind="paper" icon="image-outline" onPress={() => card.share().catch((e) => toast({ kind: "error", text: explainError(e) }))} />
          <Button title="Copy link" kind="paper" icon="copy-outline" onPress={() => Clipboard.setStringAsync(made.url).then(() => toast({ kind: "ok", text: "Gift link copied" }))} />
          <Button title="Share gift" kind="kaki" icon="share-outline" onPress={() => Share.share({ message: `A gift for you on Noren: ${made.label}, opens ${day(made.unlockAt)}. ${made.url}` })} />
        </View>
        <ShareCard ref={card.ref} data={{ art: "gift-box", amount: made.label, sym: made.sym, headline: "A gift for you on Noren", line: `opens ${day(made.unlockAt)}`, link: made.url }} />
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title="Time-lock gift" sub="Base · fork" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {!giftsDeployed(oc) ? <ErrorBlock message="Setup required: NorenGifts not deployed (config.credit.gifts is missing from the Noren server's /config)" /> : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Chip label="USDC" active={sym === "USDC"} onPress={() => setSym("USDC")} icon={<Mark id="USDC" size={22} />} />
          {(hold?.stocks ?? []).filter((x) => x.balance > 0n).map((x) => (
            <Chip key={x.sym} label={x.sym} active={sym === x.sym} onPress={() => setSym(x.sym)} icon={<Mark id={x.sym} size={22} />} />
          ))}
        </View>
        <Card style={{ gap: 10 }}>
          <Field label={`Amount (${sym})`} value={text} onChangeText={(t) => setText(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" placeholder={sym === "USDC" ? "25.00" : "0.1"} style={{ fontFamily: "SpaceMono_400Regular" }} />
          <KV k="You hold" v={bal === null ? "…" : `${units(bal, dec, 4)} ${sym}`} mono />
          <KV k="Worth now" v={value6 !== null ? `$${usdc(value6)}` : "–"} />
          {stock && sym !== "USDC" ? <KV k="Chainlink price" v={`$${usd8(stock.price8)}`} /> : null}
          <KV k="While it waits" v={sym === "USDC" ? "Earns Aave interest (variable)" : "Dividends reinvested by the stock"} />
        </Card>
        <Text weight="bold" size={15}>
          Opens in
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {OPENS.map((o) => (
            <Chip key={o.k} label={o.k} active={opens === o.s} onPress={() => setOpens(o.s)} />
          ))}
        </View>
        <Pressable style={s.note} accessibilityRole="text">
          <Ionicons name="return-down-back-outline" size={18} color={color.ai} />
          <Text size={13} color={color.dim} style={{ flex: 1 }}>
            Unclaimed {CLAIM_GRACE_S / 86400} days after it opens, it comes back to you.
          </Text>
        </Pressable>
        <Button
          title={amount ? `Lock ${units(amount, dec, 6)} ${sym}` : "Lock the gift"}
          kind="kaki"
          icon="gift-outline"
          loading={busy}
          disabled={busy || !enough || !giftsDeployed(oc)}
          hint={!amount ? "Enter an amount." : `Not enough ${sym}.`}
          onPress={create}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  qr: { backgroundColor: "#fffdf8", padding: 16, borderRadius: radius.card, borderWidth: 1, borderColor: color.hairline },
  note: { flexDirection: "row", gap: 10, alignItems: "center", padding: 12, borderRadius: radius.field, backgroundColor: color.box },
});
