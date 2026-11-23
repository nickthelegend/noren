// Start a group stocking: many people chip in USDC for one person; when it closes, the pot buys the chosen stock
// for them (or stays USDC). Chip-ins are public on Base.
import React, { useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Address } from "viem";
import { Button, Card, Chip, ErrorBlock, Field, KV, SheetHeader, Text } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Art } from "../../src/ui/Art";
import { color, gutter } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { useToast } from "../../src/ui/Toast";
import { useWallet, explainError, SLOTS } from "../../src/wallet/WalletProvider";
import { createStocking, giftsDeployed } from "../../src/chain/gifts";
import { STOCKS, USDC } from "../../src/chain/onchain";
import { day, short } from "../../src/lib/format";
import { isFork } from "../../src/lib/config";

// Fork only: a stocking that closes in minutes, so a demo needn't move the fork's clock by days (stale prices).
const DEMO_CLOSE = { k: "5 min · fork test", s: 300 };
const CLOSES = [
  { k: "1 day", s: 86400 },
  { k: "3 days", s: 3 * 86400 },
  { k: "1 week", s: 7 * 86400 },
];

export default function NewStocking() {
  const router = useRouter();
  const app = useApp();
  const { oc } = app;
  const { known, address } = useWallet();
  const toast = useToast();
  const now = useChainNow(5000);
  const closeOpts = isFork(app.cfg) ? [DEMO_CLOSE, ...CLOSES] : CLOSES;
  const [to, setTo] = useState("");
  const [buy, setBuy] = useState<Address>(STOCKS[0].token);
  const [closes, setCloses] = useState(CLOSES[1].s);
  const [busy, setBusy] = useState(false);
  const recipient = /^0x[0-9a-fA-F]{40}$/.test(to.trim()) ? (to.trim() as Address) : null;
  const others = SLOTS.filter((n) => known[n] && known[n]!.toLowerCase() !== address?.toLowerCase());

  async function create() {
    if (!oc || !recipient) return;
    setBusy(true);
    try {
      const r = await createStocking(oc, { recipient, token: buy, closesAt: now + closes });
      app.refresh();
      router.replace({ pathname: "/stocking/[id]", params: { id: String(r.id) } });
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["top", "bottom"]}>
      <SheetHeader title="Group stocking" sub="Base · fork" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {!giftsDeployed(oc) ? <ErrorBlock message="Setup required: NorenGifts not deployed (config.credit.gifts is missing from the Noren server's /config)" /> : null}
        <View style={{ alignItems: "center" }}>
          <Art name="stocking" size={120} />
        </View>
        <Card style={{ gap: 10 }}>
          <Field label="For (Base address)" value={to} onChangeText={setTo} placeholder="0x…" autoCapitalize="none" autoCorrect={false} style={{ fontFamily: "SpaceMono_400Regular", fontSize: 14 }} />
          {others.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {others.map((n) => (
                <Chip key={n} label={`Test wallet ${n}`} active={recipient?.toLowerCase() === known[n]!.toLowerCase()} onPress={() => setTo(known[n]!)} />
              ))}
            </View>
          ) : null}
          {to && !recipient ? (
            <Text size={13} color={color.bad}>
              That isn't a Base address.
            </Text>
          ) : null}
        </Card>
        <Text weight="bold" size={15}>
          The pot buys
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {STOCKS.slice(0, 7).map((x) => (
            <Chip key={x.sym} label={x.sym} active={buy === x.token} onPress={() => setBuy(x.token)} icon={<Mark id={x.sym} size={22} />} />
          ))}
          <Chip label="USDC" active={buy === USDC} onPress={() => setBuy(USDC)} icon={<Mark id="USDC" size={22} />} />
        </View>
        <Text weight="bold" size={15}>
          Closes in
        </Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {closeOpts.map((c) => (
            <Chip key={c.k} label={c.k} active={closes === c.s} onPress={() => setCloses(c.s)} />
          ))}
        </View>
        <Card>
          <KV k="Recipient" v={recipient ? short(recipient, 6) : "–"} mono />
          <KV k="Closes" v={day(now + closes)} />
          <KV k="Chip-ins" v="public on Base" />
          <KV k="Stale price or no liquidity" v="pot stays USDC" />
        </Card>
        <Button title="Open the stocking" kind="kaki" icon="people-circle-outline" loading={busy} disabled={busy || !recipient || !giftsDeployed(oc)} hint="Enter who it's for." onPress={create} />
      </ScrollView>
    </SafeAreaView>
  );
}
