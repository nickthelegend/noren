import React, { useState } from "react";
import { ScrollView, Switch, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Card, Chip, ErrorBlock, Field, KV, SheetHeader, Text, tap } from "../../src/ui/kit";
import { color, gutter } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useToast } from "../../src/ui/Toast";
import { explainError } from "../../src/wallet/WalletProvider";
import { createCircle, giftsDeployed } from "../../src/chain/gifts";
import { day, parseAmount, usdc } from "../../src/lib/format";

const JOIN = [
  { k: "1 day", s: 86400 },
  { k: "3 days", s: 3 * 86400 },
  { k: "1 week", s: 7 * 86400 },
];
const REVEAL = [
  { k: "+1 day", s: 86400 },
  { k: "+1 week", s: 7 * 86400 },
  { k: "Dec 25", s: -1 },
];

export default function NewCircle() {
  const router = useRouter();
  const app = useApp();
  const { oc, hold } = app;
  const toast = useToast();
  const [text, setText] = useState("20");
  const [join, setJoin] = useState(JOIN[1].s);
  const [reveal, setReveal] = useState(REVEAL[1].s);
  const [organiserPays, setOrganiserPays] = useState(false);
  const [busy, setBusy] = useState(false);
  const budget = parseAmount(text || "", 6);
  const now = Math.floor(Date.now() / 1000);
  const joinUntil = now + join;
  const xmas = Math.floor(Date.UTC(new Date().getUTCFullYear(), 11, 25, 9) / 1000);
  const revealAt = reveal === -1 ? Math.max(xmas, joinUntil + 3600) : joinUntil + reveal;

  async function create() {
    if (!oc || !budget) return;
    setBusy(true);
    try {
      const r = await createCircle(oc, { budget, joinUntil, revealAt, organiserPays });
      app.refresh();
      router.replace({ pathname: "/circle/[id]", params: { id: String(r.id), created: "1" } });
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["top", "bottom"]}>
      <SheetHeader title="Secret Santa" sub="New circle" onClose={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {!giftsDeployed(oc) ? <ErrorBlock message="Setup required: NorenGifts not deployed (config.credit.gifts is missing from the Noren server's /config)" /> : null}
        <Card style={{ gap: 10 }}>
          <Field label="Budget per person (USDC)" value={text} onChangeText={(t) => setText(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" style={{ fontFamily: "SpaceMono_400Regular" }} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}>
            <View style={{ flex: 1 }}>
              <Text weight="bold" size={15}>
                Organiser pays
              </Text>
              <Text size={13} color={color.faint}>
                Only you need USDC
              </Text>
            </View>
            <Switch
              value={organiserPays}
              onValueChange={(v) => {
                tap();
                setOrganiserPays(v);
              }}
              trackColor={{ false: color.box2, true: color.ai }}
              thumbColor="#fffdf8"
              accessibilityLabel="Organiser pays"
            />
          </View>
        </Card>
        <Text weight="bold" size={15}>
          Joining closes in
        </Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {JOIN.map((o) => (
            <Chip key={o.k} label={o.k} active={join === o.s} onPress={() => setJoin(o.s)} />
          ))}
        </View>
        <Text weight="bold" size={15}>
          Reveal day
        </Text>
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {REVEAL.map((o) => (
            <Chip key={o.k} label={o.k} active={reveal === o.s} onPress={() => setReveal(o.s)} />
          ))}
        </View>
        <Card>
          <KV k="Joining closes" v={day(joinUntil)} />
          <KV k="Everyone unwraps" v={day(revealAt)} />
          <KV k="Each member pays" v={organiserPays ? "nothing" : budget ? `${usdc(budget)} USDC` : "–"} />
          <KV k="Your USDC" v={hold ? usdc(hold.usdc) : "…"} mono />
          <KV k="Members" v="3 to 20" />
        </Card>
        <Button title="Create circle" kind="kaki" icon="people-outline" loading={busy} disabled={busy || !budget || !giftsDeployed(oc)} hint={!budget ? "Enter a budget." : undefined} onPress={create} />
      </ScrollView>
    </SafeAreaView>
  );
}
