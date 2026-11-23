import React, { useEffect, useState } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Card, ErrorBlock, Row, Screen, SectionTitle, Segmented, Skeleton, StateBlock, Tag, Text } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Art } from "../../src/ui/Art";
import { Spot, useTour } from "../../src/ui/Tour";
import { color, radius, shadow } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { useChainNow } from "../../src/state/useChainNow";
import { usePullRefresh } from "../../src/state/usePullRefresh";
import { useWallet, explainError } from "../../src/wallet/WalletProvider";
import { bps, countdown, day, duration, short, units, usdc } from "../../src/lib/format";
import { statusLabel } from "../../src/lib/disputes";
import { disputeDays, fmtDays, median } from "../../src/lib/gifts";
import { decimalsOf, symOf } from "../../src/chain/onchain";
import { disputeStats, protectedMerchants, type DisputeStats, type ProtectedMerchant } from "../../src/chain/protectStats";
import { indexedDisputes } from "../../src/chain/protectIndex";

const TOUR = [
  { id: "disputes.stats", title: "Days, not months", body: "Live from NorenProtect on Base: open disputes, refunds, and how long they took." },
  { id: "disputes.list", title: "Every protected payment", body: "Tap one for its live timeline, or open a dispute in one tap." },
];

export default function Disputes() {
  const router = useRouter();
  const app = useApp();
  const { cfg, oc, tick } = app;
  const { nameOf } = useWallet();
  const pull = usePullRefresh(app.refresh);
  const now = useChainNow();
  const [view, setView] = useState<"payments" | "merchants">("payments");
  const [stats, setStats] = useState<DisputeStats | null>(null);
  const [merchants, setMerchants] = useState<ProtectedMerchant[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useTour("disputes", TOUR, !!cfg);
  const protect = cfg?.credit?.protect ?? null;

  useEffect(() => {
    if (!oc || !cfg || !protect) return;
    let on = true;
    // The Noren server's index first (no cold chain reads), the chain if the server has none.
    indexedDisputes(oc.address)
      .then((x) => on && (setStats(x.stats), setMerchants(x.merchants), setErr(null)))
      .catch(() => {
        disputeStats(oc.pub, protect, cfg.deployment.usdc, oc.stocksFrom)
          .then((x) => on && (setStats(x), setErr(null)))
          .catch((e) => on && setErr(explainError(e)));
        protectedMerchants(oc.pub, protect, cfg.deployment.usdc, oc.stocksFrom)
          .then((x) => on && setMerchants(x))
          .catch((e) => on && setErr(explainError(e)));
      });
    return () => {
      on = false;
    };
  }, [oc, cfg, protect, tick]);

  const list = app.protectedPayments;
  const active = (list ?? []).filter((p) => p.state === "Disputed" || p.state === "Contested");
  const open = (list ?? []).filter((p) => p.state === "Held");
  const closed = (list ?? []).filter((p) => p.state === "Refunded" || p.state === "Released");
  const med = stats ? median(disputeDays(stats.pairs)) : null;

  const row = (p: NonNullable<typeof list>[number]) => {
    const st = statusLabel(p.state, p.bonded);
    return (
      <Row
        key={p.id}
        onPress={() => router.push({ pathname: "/dispute/[id]", params: { id: p.id } })}
        icon={<Mark id={symOf(p.token)} size={40} />}
        title={`${units(p.amount, decimalsOf(p.token), 4)} ${symOf(p.token)}`}
        meta={p.deadline ? `${st.label} · ${countdown(p.deadline, now)}` : `${st.label} · paid ${day(p.paidAt)}`}
        right={p.state === "Held" && now < p.windowEnd ? "Dispute" : undefined}
        rightColor={color.kakiInk}
      />
    );
  };

  return (
    <Screen title="Disputes" scrollProps={{ refreshControl: <RefreshControl {...pull} tintColor={color.ai} /> }}>
      <Spot id="disputes.stats">
        <View style={[s.stats, shadow.float]}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Text size={13} weight="bold" color="rgba(251,248,241,0.72)">
              NorenProtect · all buyers on this fork
            </Text>
          </View>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Big label="Median dispute" value={stats ? fmtDays(med) : "…"} />
            <Big label="Open now" value={stats ? String(stats.open) : "…"} />
          </View>
          <View style={s.statsFoot}>
            <Text size={13} color="rgba(251,248,241,0.8)" style={{ flex: 1 }}>
              {stats ? `${stats.refunded} refunded · $${usdc(stats.refundedUsdc)} USDC back to buyers` : "reading events…"}
            </Text>
          </View>
          <View style={s.compare}>
            <Text size={12} color="rgba(251,248,241,0.7)" style={{ flex: 1 }}>
              Card dispute: about 100 days (a real bank's written estimate)
            </Text>
            <Text size={12} weight="bold" color="#fbf8f1" style={{ flex: 1, textAlign: "right" }}>
              Noren: at most 5 days (48 h + 72 h)
            </Text>
          </View>
        </View>
      </Spot>

      {!protect && cfg ? <ErrorBlock message="Setup required: NorenProtect isn't in this server's config (pnpm dev:all on the base branch)" /> : null}
      {err ? <ErrorBlock message={err} /> : null}
      {app.protectError ? <ErrorBlock message={app.protectError} onRetry={app.refresh} /> : null}

      <View style={{ marginTop: 16 }}>
        <Segmented<"payments" | "merchants">
          value={view}
          onChange={setView}
          options={[
            { id: "payments", label: "My payments" },
            { id: "merchants", label: "Merchants" },
          ]}
        />
      </View>

      {view === "payments" ? (
        <Spot id="disputes.list">
          {!list && !app.protectError ? (
            <Card style={{ marginTop: 16 }}>
              <Skeleton rows={3} height={30} />
            </Card>
          ) : list && !list.length ? (
            <View style={{ marginTop: 16, alignItems: "center", gap: 10 }}>
              <Art name="empty-disputes" size={160} />
              <View style={{ alignSelf: "stretch" }}>
                <StateBlock icon="shield-checkmark-outline" title="No protected payments yet" action="Pay" onAction={() => router.push("/(tabs)/pay")} />
              </View>
            </View>
          ) : (
            <>
              {active.length ? (
                <>
                  <SectionTitle title="In progress" />
                  <Card style={{ paddingVertical: 6 }}>{active.map(row)}</Card>
                </>
              ) : null}
              {open.length ? (
                <>
                  <SectionTitle title="Protected now" />
                  <Card style={{ paddingVertical: 6 }}>{open.map(row)}</Card>
                </>
              ) : null}
              {closed.length ? (
                <>
                  <SectionTitle title="Closed" />
                  <Card style={{ paddingVertical: 6 }}>{closed.map(row)}</Card>
                </>
              ) : null}
            </>
          )}
        </Spot>
      ) : !merchants ? (
        <Card style={{ marginTop: 16 }}>
          <Skeleton rows={3} height={30} />
        </Card>
      ) : !merchants.length ? (
        <View style={{ marginTop: 16 }}>
          <StateBlock icon="storefront-outline" title="No merchant has published protection terms" />
        </View>
      ) : (
        <View style={{ gap: 10, marginTop: 16 }}>
          {merchants.map((m) => {
            const demo = cfg?.credit?.protectDemo?.merchant?.toLowerCase() === m.merchant.toLowerCase();
            const lost = m.record.lostByDefault + m.record.lostByRuling;
            return (
              <Card key={m.merchant} style={{ paddingVertical: 4 }}>
                <Row
                  onPress={() => router.push({ pathname: "/merchant/[address]", params: { address: m.merchant } })}
                  icon={<Mark id={demo ? "DE" : m.merchant.slice(2, 4)} size={40} />}
                  title={demo ? "AI video app" : nameOf(m.merchant) ?? short(m.merchant, 6)}
                  meta={m.terms ? `${duration(m.terms.windowSeconds)} window · ${bps(m.terms.penaltyBps)} penalty · ${m.terms.bondMode ? "bond" : "escrow"}` : "terms withdrawn"}
                  right={`${m.record.payments} paid`}
                  rightMeta={`${m.record.disputes} disputed · ${lost} lost`}
                />
                <View style={s.bondRow}>
                  {demo ? <Tag label="Test merchant · fork" tone="kaki" /> : null}
                  <Tag label={`Bond $${usdc(m.bond.staked)}`} tone="ai" />
                  <Tag label={`Free $${usdc(m.bond.free)}`} tone="ok" />
                  {m.bond.slashed > 0n ? <Tag label={`Slashed $${usdc(m.bond.slashed)}`} tone="bad" /> : null}
                </View>
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

function Big({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text weight="bold" size={30} color="#fbf8f1" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text size={12} weight="bold" color="rgba(251,248,241,0.66)">
        {label}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  stats: { backgroundColor: color.ai, borderRadius: radius.card, padding: 20, gap: 14 },
  statsFoot: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: "rgba(251,248,241,0.14)" },
  compare: { flexDirection: "row", gap: 12, backgroundColor: "rgba(251,248,241,0.08)", borderRadius: radius.field, padding: 12 },
  bondRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingBottom: 12 },
});
