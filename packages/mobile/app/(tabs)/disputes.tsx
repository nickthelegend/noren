import React, { useEffect, useState } from "react";
import { RefreshControl, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Card, ErrorBlock, Row, Screen, SectionTitle, Skeleton, StateBlock, Tag, Text } from "../../src/ui/kit";
import { Mark } from "../../src/ui/Logo";
import { Spot, useTour } from "../../src/ui/Tour";
import { color, radius } from "../../src/ui/theme";
import { useApp } from "../../src/state/AppProvider";
import { usePullRefresh } from "../../src/state/usePullRefresh";
import { countdown, day, units } from "../../src/lib/format";
import { statusLabel } from "../../src/lib/disputes";
import { decimalsOf, symOf } from "../../src/chain/onchain";

const TOUR = [
  { id: "disputes.compare", title: "Days, not months", body: "48 h for the merchant, 72 h for the arbiter. Silence refunds you." },
  { id: "disputes.list", title: "Every protected payment", body: "Tap one to see its live timeline or open a dispute in one tap." },
];

export default function Disputes() {
  const router = useRouter();
  const app = useApp();
  const pull = usePullRefresh(app.refresh);
  const [now, setNow] = useState(Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  useTour("disputes", TOUR, !!app.cfg);
  const list = app.protectedPayments;
  const active = (list ?? []).filter((p) => p.state === "Disputed" || p.state === "Contested");
  const open = (list ?? []).filter((p) => p.state === "Held");
  const closed = (list ?? []).filter((p) => p.state === "Refunded" || p.state === "Released");

  const row = (p: NonNullable<typeof list>[number]) => {
    const st = statusLabel(p.state, p.bonded);
    return (
      <Row
        key={p.id}
        onPress={() => router.push({ pathname: "/dispute/[id]", params: { id: p.id } })}
        icon={<Mark id={symOf(p.token)} size={40} />}
        title={`${units(p.amount, decimalsOf(p.token), 4)} ${symOf(p.token)}`}
        meta={p.deadline ? `${st.label} · ${countdown(p.deadline, now)}` : `${st.label} · paid ${day(p.paidAt)}`}
        right={p.state === "Held" ? "Dispute" : undefined}
        rightColor={color.kakiInk}
      />
    );
  };

  return (
    <Screen title="Disputes" scrollProps={{ refreshControl: <RefreshControl {...pull} tintColor={color.ai} /> }}>
      <Spot id="disputes.compare">
        <View style={s.compare}>
          <View style={[s.side, { backgroundColor: color.box2 }]}>
            <Text size={12} weight="bold" color={color.faint}>
              Card dispute
            </Text>
            <Text weight="bold" size={26} color={color.dim} style={{ marginTop: 2 }}>
              ~100 days
            </Text>
            <Text size={12} color={color.faint} style={{ marginTop: 2 }}>
              a real bank's written estimate
            </Text>
          </View>
          <View style={[s.side, { backgroundColor: color.ai }]}>
            <Text size={12} weight="bold" color="rgba(251,248,241,0.7)">
              Noren
            </Text>
            <Text weight="bold" size={26} color="#fbf8f1" style={{ marginTop: 2 }}>
              ≤ 5 days
            </Text>
            <Text size={12} color="rgba(251,248,241,0.7)" style={{ marginTop: 2 }}>
              48 h merchant + 72 h arbiter
            </Text>
          </View>
        </View>
      </Spot>

      {app.protectError ? (
        <View style={{ marginTop: 12 }}>
          <ErrorBlock message={app.protectError} onRetry={app.refresh} />
        </View>
      ) : null}

      <Spot id="disputes.list">
        {!list && !app.protectError ? (
          <Card style={{ marginTop: 16 }}>
            <Skeleton rows={3} height={30} />
          </Card>
        ) : list && !list.length ? (
          <View style={{ marginTop: 16 }}>
            <StateBlock icon="shield-checkmark-outline" title="No protected payments yet" action="Pay" onAction={() => router.push("/(tabs)/pay")} />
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
      {list?.length ? (
        <View style={{ marginTop: 12, alignItems: "flex-start" }}>
          <Tag label={`${list.length} protected payment${list.length === 1 ? "" : "s"} · NorenProtect on Base`} />
        </View>
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  compare: { flexDirection: "row", gap: 10 },
  side: { flex: 1, borderRadius: radius.surface, padding: 16, minHeight: 112, justifyContent: "center" },
});
