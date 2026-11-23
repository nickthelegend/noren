import React, { useEffect, useRef } from "react";
import { Animated, Easing, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Headline, Text, TxHash } from "./kit";
import { color, gutter, radius, shadow } from "./theme";

export type ReceiptRow = { k: string; v: string; tone?: string; mono?: boolean };

/** The success screen body: a seal that settles in, the headline, and a paper receipt with the tx hashes. */
export function Receipt({ headline, amount, rows, txs, next }: { headline: string[]; amount?: string; rows: ReceiptRow[]; txs: { label: string; hash: string }[]; next?: { title: string; rows: ReceiptRow[] } }) {
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(pop, { toValue: 1, duration: 420, easing: Easing.bezier(0.2, 0.7, 0.2, 1), useNativeDriver: true }).start();
  }, [pop]);
  return (
    <ScrollView contentContainerStyle={{ padding: gutter, paddingTop: 28, gap: 14 }}>
      <View style={{ alignItems: "center", gap: 14 }}>
        <Animated.View style={[s.seal, { opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }] }]}>
          <Ionicons name="checkmark" size={40} color="#fffdf8" />
        </Animated.View>
        <Headline parts={headline} size={32} center />
        {amount ? (
          <Text weight="bold" size={22} mono color={color.ai}>
            {amount}
          </Text>
        ) : null}
      </View>
      <View style={[s.card, shadow.card]}>
        {rows.map((r) => (
          <View key={r.k} style={s.row}>
            <Text size={14} color={color.dim}>
              {r.k}
            </Text>
            <Text size={14} weight="bold" mono={r.mono} color={r.tone ?? color.ink} style={{ flexShrink: 1, textAlign: "right" }}>
              {r.v}
            </Text>
          </View>
        ))}
        <View style={s.perf} />
        <View style={{ gap: 8 }}>
          {txs.map((t) => (
            <TxHash key={t.hash} hash={t.hash} label={t.label} />
          ))}
        </View>
      </View>
      {next ? (
        <View style={[s.card, shadow.card]}>
          <Text weight="bold" size={16} style={{ marginBottom: 4 }}>
            {next.title}
          </Text>
          {next.rows.map((r) => (
            <View key={r.k} style={s.row}>
              <Text size={14} color={color.dim}>
                {r.k}
              </Text>
              <Text size={14} weight="bold" mono={r.mono} color={r.tone ?? color.ink}>
                {r.v}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  seal: { width: 76, height: 76, borderRadius: 38, backgroundColor: color.ok, alignItems: "center", justifyContent: "center" },
  card: { backgroundColor: color.card, borderRadius: radius.card, padding: 18, borderWidth: 1, borderColor: color.hairline },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 9 },
  perf: { height: 1, borderTopWidth: 1, borderColor: color.hairline2, borderStyle: "dashed", marginVertical: 10 },
});
