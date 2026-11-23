// One protected payment: its live timeline (paid → window → dispute → merchant reply by 48 h → arbiter by 72 h →
// refunded or released), a one-tap dispute (reason chips, evidence hashed on the device: only the hash goes on-chain),
// and "Settle" when the merchant or the arbiter let their deadline pass.
import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { Hex } from "viem";
import { Button, Card, Chip, ErrorBlock, KV, Row, SheetHeader, Skeleton, Tag, Text, TxHash } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { color, font, gutter, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useToast } from "../../src/ui/Toast";
import { explainError } from "../../src/wallet/WalletProvider";
import { DISPUTE_REASONS, evidenceHash, openDispute, protectTimeline, protectedPayment, resolveByDefault, type ProtectedPayment } from "../../src/chain/protect";
import { canDispute, canSettle, claimOf, statusLabel } from "../../src/lib/disputes";
import { countdown, short, units, when } from "../../src/lib/format";
import { decimalsOf, symOf } from "../../src/chain/onchain";

export default function Dispute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const app = useApp();
  const { oc, cfg } = app;
  const toast = useToast();
  const [p, setP] = useState<ProtectedPayment | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [now, setNow] = useState(Math.floor(Date.now() / 1000));
  const [reason, setReason] = useState<number | null>(null);
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [tx, setTx] = useState<{ label: string; hash: Hex } | null>(null);
  const protect = cfg?.credit?.protect ?? null;

  const load = () => {
    if (!oc || !protect || !/^0x[0-9a-fA-F]{64}$/.test(id ?? "")) return;
    protectedPayment(oc.pub, protect, id as Hex)
      .then((x) => (setP(x), setErr(null)))
      .catch((e) => setErr(explainError(e)));
  };
  useEffect(load, [oc, protect, id, app.tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const run = async (label: string, f: () => Promise<Hex>) => {
    setBusy(label);
    try {
      const h = await f();
      setTx({ label, hash: h });
      toast({ kind: "ok", text: label, tx: h });
      app.refresh();
      load();
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(null);
    }
  };

  const mine = !!p && !!oc && p.buyer.toLowerCase() === oc.address.toLowerCase();
  const sym = p ? symOf(p.token) : "";
  const dec = p ? decimalsOf(p.token) : 6;
  const st = p ? statusLabel(p.state, p.bonded) : null;
  const claim = p ? (p.state === "Held" ? claimOf(p.amount, p.usedUnits, p.totalUnits) : p.claim) : 0n;

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title="Protected payment" sub={p ? `Paid ${when(p.paidAt)}` : undefined} onClose={() => router.back()} back />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {!protect ? <ErrorBlock message="Setup required: NorenProtect isn't in this server's config (pnpm dev:all on the base branch)" /> : null}
        {err ? <ErrorBlock message={err} onRetry={load} /> : null}
        {!p && !err ? (
          <Card>
            <Skeleton rows={4} />
          </Card>
        ) : p ? (
          <>
            <Card style={{ gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Mark id={sym} size={44} />
                <View style={{ flex: 1 }}>
                  <Text weight="bold" size={24} mono>
                    {units(p.amount, dec, 6)} {sym}
                  </Text>
                  <Text size={12} mono color={color.faint}>
                    to {short(p.merchant, 6)}
                  </Text>
                </View>
                {st ? <Tag label={st.label} tone={st.tone} /> : null}
              </View>
              {p.deadline ? (
                <View style={s.due}>
                  <Ionicons name="time-outline" size={18} color={color.kakiInk} />
                  <Text weight="bold" size={15} color={color.kakiInk} style={{ flex: 1 }}>
                    {p.state === "Held" ? "Dispute window closes in" : p.state === "Disputed" ? "Merchant must answer in" : "Arbiter must rule in"}
                  </Text>
                  <Text weight="bold" size={15} mono color={color.kakiInk}>
                    {countdown(p.deadline, now)}
                  </Text>
                </View>
              ) : null}
            </Card>

            <Card>
              <Text weight="bold" size={16} style={{ marginBottom: 8 }}>
                Timeline
              </Text>
              {protectTimeline(p, now).map((step, i, all) => (
                <View key={step.key} style={s.step}>
                  <View style={{ alignItems: "center" }}>
                    <View style={[s.node, step.done && { backgroundColor: color.ok, borderColor: color.ok }, step.due && { borderColor: color.kaki, backgroundColor: color.kakiWash }]}>
                      {step.done ? <Ionicons name="checkmark" size={13} color="#fffdf8" /> : null}
                    </View>
                    {i < all.length - 1 ? <View style={s.line} /> : null}
                  </View>
                  <View style={{ flex: 1, paddingBottom: 16 }}>
                    <Text weight="bold" size={14}>
                      {step.label}
                    </Text>
                    <Text size={12} color={step.due ? color.kakiInk : color.faint}>
                      {when(step.at)}
                      {step.due ? ` · ${countdown(step.at, now)}` : ""}
                    </Text>
                  </View>
                </View>
              ))}
            </Card>

            <Card>
              <KV k={p.state === "Held" ? "You could claim" : "Claim"} v={`${units(claim, dec, 6)} ${sym}`} mono />
              {p.totalUnits ? <KV k="Merchant-published usage" v={`${p.usedUnits} of ${p.totalUnits} used`} /> : null}
              <KV k="Held as" v={p.bonded ? "Merchant paid, bond locked" : "Escrow"} />
              <KV k="Penalty if merchant loses" v={`${p.penaltyBps / 100}%`} />
              <KV k="Arbiter" v={short(p.arbiter, 6)} mono />
            </Card>

            {mine && canDispute(p, now) ? (
              <Card style={{ gap: 12 }}>
                <Text weight="bold" size={16}>
                  Open a dispute
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                  {DISPUTE_REASONS.map((r, i) => (
                    <Chip key={r} label={r} active={reason === i} onPress={() => setReason(i)} />
                  ))}
                </View>
                <TextInput
                  value={evidence}
                  onChangeText={setEvidence}
                  placeholder="What happened (stays on this phone)"
                  placeholderTextColor={color.faint}
                  multiline
                  style={s.evidence}
                  accessibilityLabel="Evidence"
                />
                {evidence ? (
                  <Text size={12} mono color={color.faint}>
                    on-chain: {short(evidenceHash(evidence), 10)}
                  </Text>
                ) : null}
                <Button
                  title={`Dispute · claim ${units(claim, dec, 4)} ${sym}`}
                  kind="bad"
                  icon="flag-outline"
                  loading={busy === "Dispute opened"}
                  disabled={!!busy || reason === null}
                  hint="Pick a reason."
                  onPress={() => run("Dispute opened", () => openDispute(oc!.pub, oc!.wallet, protect!, p.id, reason!, evidence))}
                />
              </Card>
            ) : null}

            {canSettle(p, now) ? (
              <Button
                title={p.state === "Disputed" ? "Settle: the merchant didn't answer" : "Settle: the arbiter didn't rule"}
                kind="kaki"
                icon="checkmark-done-outline"
                loading={busy === "Settled"}
                disabled={!!busy}
                onPress={() => run("Settled", () => resolveByDefault(oc!.pub, oc!.wallet, protect!, p.id))}
              />
            ) : null}
            {tx ? <TxHash hash={tx.hash} label={tx.label} /> : null}

            <Card style={{ paddingVertical: 4 }}>
              <Row title="Merchant's public record" onPress={() => router.push({ pathname: "/merchant/[address]", params: { address: p.merchant } })} />
            </Card>

            <View style={[s.compare, shadow.card]}>
              <Text size={13} color={color.dim} style={{ flex: 1 }}>
                Card dispute: about 100 days (a real bank's written estimate)
              </Text>
              <View style={s.vs} />
              <Text size={13} weight="bold" color={color.ai} style={{ flex: 1 }}>
                Noren: at most 5 days after you open a dispute (48 h merchant + 72 h arbiter)
              </Text>
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  due: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: color.kakiWash, borderRadius: radius.field, padding: 12 },
  step: { flexDirection: "row", gap: 12 },
  node: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: color.hairline2, alignItems: "center", justifyContent: "center", backgroundColor: color.card },
  line: { width: 2, flex: 1, backgroundColor: color.hairline, marginVertical: 2 },
  evidence: { minHeight: 88, borderRadius: radius.field, borderWidth: 1, borderColor: color.hairline2, padding: 12, fontFamily: font.regular, fontSize: 15, color: color.ink, textAlignVertical: "top", backgroundColor: color.card },
  compare: { flexDirection: "row", gap: 12, alignItems: "center", backgroundColor: color.card, borderRadius: radius.surface, padding: 14, borderWidth: 1, borderColor: color.hairline },
  vs: { width: 1, alignSelf: "stretch", backgroundColor: color.hairline },
});
