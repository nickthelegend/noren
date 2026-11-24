// One protected payment: its live timeline (paid → window → dispute → merchant reply by 48 h → arbiter by 72 h →
// refunded or released), a one-tap dispute (reason chips, evidence hashed on the device: only the hash goes on-chain),
// and "Settle" when the merchant or the arbiter let their deadline pass.
import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import type { Hex } from "viem";
import { Button, Card, Chip, ErrorBlock, KV, Row, SheetHeader, Skeleton, StateBlock, Tag, Text, TxHash } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { color, font, gutter, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { useToast } from "../../src/ui/Toast";
import { explainError, useWallet } from "../../src/wallet/WalletProvider";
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
  const { nameOf } = useWallet();
  const [p, setP] = useState<ProtectedPayment | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const now = useChainNow();
  const [reason, setReason] = useState<number | null>(null);
  const [evidence, setEvidence] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [tx, setTx] = useState<{ label: string; hash: Hex } | null>(null);
  const protect = cfg?.credit?.protect ?? null;

  const badId = !/^0x[0-9a-fA-F]{64}$/.test(id ?? "");
  const load = () => {
    if (!oc || !protect || badId) return;
    protectedPayment(oc.pub, protect, id as Hex)
      .then((x) => (setP(x), setErr(null)))
      .catch((e) => setErr(explainError(e)));
  };
  useEffect(load, [oc, protect, id, app.tick]); // eslint-disable-line react-hooks/exhaustive-deps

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
  // Only a dispute about unused prepaid credits (reason 2) is limited to the unused share (NorenProtect.openDispute).
  const claim = p ? (p.state === "Held" ? (reason === 2 ? claimOf(p.amount, p.usedUnits, p.totalUnits) : p.amount) : p.claim) : 0n;
  const stageStart = p ? (p.state === "Held" ? p.paidAt : p.state === "Disputed" ? p.disputedAt : p.contestedAt) : 0;
  const progress = p && p.deadline > stageStart ? Math.min(1, Math.max(0, (now - stageStart) / (p.deadline - stageStart))) : 1;
  const demo = !!p && cfg?.credit?.protectDemo?.merchant?.toLowerCase() === p.merchant.toLowerCase();

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <SheetHeader title="Protected payment" sub={p && p.state !== "None" ? `Paid ${when(p.paidAt)}` : undefined} onClose={() => router.back()} back />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40, gap: 14 }} keyboardShouldPersistTaps="handled">
        {!protect ? <ErrorBlock message="Setup required: NorenProtect isn't in this server's config (pnpm dev:all on the base branch)" /> : null}
        {err ? <ErrorBlock message={err} onRetry={load} /> : null}
        {badId || p?.state === "None" ? (
          <StateBlock icon="search-outline" title="No protected payment here" body={badId ? "This link doesn't hold a Noren payment id. Open the payment from the Disputes tab." : "NorenProtect has no payment with this id on Base."} />
        ) : !p && !err ? (
          <Card>
            <Skeleton rows={4} />
          </Card>
        ) : p ? (
          <>
            <View style={[s.hero, shadow.float]}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Mark id={sym} size={44} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text weight="bold" size={26} mono color="#fbf8f1" numberOfLines={1} adjustsFontSizeToFit>
                    {units(p.amount, dec, 6)} {sym}
                  </Text>
                  <Text size={12} mono color="rgba(251,248,241,0.7)">
                    to {nameOf(p.merchant) ?? (demo ? "AI video app" : short(p.merchant, 6))}
                  </Text>
                </View>
                {st ? <Tag label={st.label} tone={st.tone === "ai" ? "muted" : st.tone} /> : null}
              </View>
              {p.deadline ? (
                <View style={s.heroDue}>
                  <Text size={12} weight="bold" color="rgba(251,248,241,0.7)">
                    {p.state === "Held" ? "Dispute window closes in" : p.state === "Disputed" ? "Merchant must answer in" : "Arbiter must rule in"}
                  </Text>
                  <Text weight="bold" size={30} mono color="#fbf8f1">
                    {countdown(p.deadline, now)}
                  </Text>
                  <View style={s.track}>
                    <View style={[s.fill, { width: `${progress * 100}%` }]} />
                  </View>
                  <Text size={12} color="rgba(251,248,241,0.7)">
                    {p.state === "Held" ? "then the merchant is paid" : "silence refunds you"} · {when(p.deadline)}
                  </Text>
                </View>
              ) : (
                <View style={s.heroDue}>
                  <Text weight="bold" size={18} color="#fbf8f1">
                    {p.state === "Refunded" ? "Refunded to you" : "Closed · the merchant was paid"}
                  </Text>
                </View>
              )}
            </View>

            <Card>
              <Text weight="bold" size={16} style={{ marginBottom: 12 }}>
                Timeline
              </Text>
              {protectTimeline(p, now).map((step, i, all) => (
                <View key={step.key} style={s.step}>
                  <View style={{ alignItems: "center", width: 32 }}>
                    <View style={[s.node, step.done && s.nodeDone, step.due && s.nodeDue]}>
                      <Ionicons name={step.done ? "checkmark" : step.due ? "time-outline" : "ellipse-outline"} size={15} color={step.done ? "#fffdf8" : step.due ? color.kakiInk : color.faint} />
                    </View>
                    {i < all.length - 1 ? <View style={[s.line, step.done && { backgroundColor: color.ok }]} /> : null}
                  </View>
                  <View style={[s.stepBody, step.due && s.stepDue]}>
                    <Text weight="bold" size={15} color={step.due ? color.kakiInk : color.ink}>
                      {step.label}
                    </Text>
                    <Text size={12} mono color={step.due ? color.kakiInk : color.faint}>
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
  hero: { backgroundColor: color.ai, borderRadius: radius.card, padding: 20, gap: 16 },
  heroDue: { gap: 6, paddingTop: 14, borderTopWidth: 1, borderTopColor: "rgba(251,248,241,0.14)" },
  track: { height: 6, borderRadius: 3, backgroundColor: "rgba(251,248,241,0.16)", overflow: "hidden", marginVertical: 4 },
  fill: { height: 6, borderRadius: 3, backgroundColor: color.kaki },
  step: { flexDirection: "row", gap: 10 },
  node: { width: 30, height: 30, borderRadius: 15, borderWidth: 1.5, borderColor: color.hairline2, alignItems: "center", justifyContent: "center", backgroundColor: color.card },
  nodeDone: { backgroundColor: color.ok, borderColor: color.ok },
  nodeDue: { borderColor: color.kaki, backgroundColor: color.kakiWash },
  line: { width: 2, flex: 1, minHeight: 12, backgroundColor: color.hairline, marginVertical: 3 },
  stepBody: { flex: 1, marginBottom: 10, paddingVertical: 4, paddingHorizontal: 2, gap: 2 },
  stepDue: { backgroundColor: color.kakiWash, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
  evidence: { minHeight: 88, borderRadius: radius.field, borderWidth: 1, borderColor: color.hairline2, padding: 12, fontFamily: font.regular, fontSize: 15, color: color.ink, textAlignVertical: "top", backgroundColor: color.card },
  compare: { flexDirection: "row", gap: 12, alignItems: "center", backgroundColor: color.card, borderRadius: radius.surface, padding: 14, borderWidth: 1, borderColor: color.hairline },
  vs: { width: 1, alignSelf: "stretch", backgroundColor: color.hairline },
});
