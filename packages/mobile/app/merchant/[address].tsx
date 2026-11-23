// A merchant's public record on NorenProtect: terms, bond (staked / locked / free / slashed) and every outcome.
import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Address } from "viem";
import { Card, ErrorBlock, KV, SectionTitle, SheetHeader, Skeleton, Stat, Tag, Text } from "../../src/ui/kit";
import { color, gutter } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useMerchant } from "../../src/state/useMerchant";
import { bps, duration, short, usdc } from "../../src/lib/format";

export default function Merchant() {
  const { address } = useLocalSearchParams<{ address: string }>();
  const router = useRouter();
  const { cfg } = useApp();
  const m = useMerchant(/^0x[0-9a-fA-F]{40}$/.test(address ?? "") ? (address as Address) : null);
  const demo = cfg?.credit?.protectDemo?.merchant?.toLowerCase() === address?.toLowerCase();
  const r = m.record;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["top", "bottom"]}>
      <SheetHeader title={demo ? "Demo AI video app" : "Merchant record"} sub={short(address, 8)} onClose={() => router.back()} back />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40 }}>
        {demo ? (
          <View style={{ marginBottom: 12, alignItems: "flex-start" }}>
            <Tag label="Demo merchant · Base fork" tone="kaki" />
          </View>
        ) : null}
        {m.error ? <ErrorBlock message={m.error} onRetry={m.reload} /> : null}

        <Card>
          <Text weight="bold" size={16} style={{ marginBottom: 4 }}>
            Terms
          </Text>
          {m.terms === undefined ? (
            <Skeleton rows={3} />
          ) : m.terms === null ? (
            <Text color={color.dim}>No NorenProtect terms: payments to this merchant aren't protected.</Text>
          ) : (
            <>
              <KV k="Dispute window" v={duration(m.terms.windowSeconds)} />
              <KV k="Merchant replies within" v="48 hours" />
              <KV k="Arbiter rules within" v="72 hours" />
              <KV k="Arbiter" v={short(m.terms.arbiter, 6)} mono />
              <KV k="Penalty if it loses" v={bps(m.terms.penaltyBps)} />
              <KV k="Mode" v={m.terms.bondMode ? "Bond" : "Escrow"} />
            </>
          )}
        </Card>

        <SectionTitle title="Bond (USDC)" />
        {!m.bond ? (
          <Card>
            <Skeleton rows={2} />
          </Card>
        ) : (
          <View style={s.grid}>
            <View style={s.cell}><Stat label="Staked" value={usdc(m.bond.staked)} mono /></View>
            <View style={s.cell}><Stat label="Locked" value={usdc(m.bond.locked)} mono /></View>
            <View style={s.cell}><Stat label="Free" value={usdc(m.bond.free)} mono tone={color.ok} /></View>
            <View style={s.cell}><Stat label="Slashed" value={usdc(m.bond.slashed)} mono tone={m.bond.slashed > 0n ? color.bad : undefined} /></View>
          </View>
        )}

        <SectionTitle title="Record" />
        {!r ? (
          <Card>
            <Skeleton rows={3} />
          </Card>
        ) : (
          <>
            <View style={s.grid}>
              <View style={s.cell}><Stat label="Payments" value={String(r.payments)} /></View>
              <View style={s.cell}><Stat label="Disputes" value={String(r.disputes)} /></View>
            </View>
            <Card style={{ marginTop: 10 }}>
              <KV k="Refunded by the merchant" v={String(r.refundedByMerchant)} tone={color.ok} />
              <KV k="Lost by default (silent 48 h)" v={String(r.lostByDefault)} tone={r.lostByDefault ? color.bad : undefined} />
              <KV k="Lost by ruling" v={String(r.lostByRuling)} tone={r.lostByRuling ? color.bad : undefined} />
              <KV k="Won" v={String(r.won)} />
              <KV k="Arbiter timeouts" v={String(r.arbiterTimeouts)} />
            </Card>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({ grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 }, cell: { width: "48%", flexGrow: 1 } });
