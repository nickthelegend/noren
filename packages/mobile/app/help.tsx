// Help: short, plain answers to what people ask before they pay. Every claim here is how the app and contracts behave
// today (see the README's "Honest limits"); nothing promises what the build doesn't do.
import React, { useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Card, Headline, Row, SectionTitle, SheetHeader, Text, tap } from "../src/ui/kit";
import { color, gutter } from "../src/ui/theme";
import { TAGLINE } from "../src/lib/copy";
import { WEB } from "../src/lib/config";

const QA: { q: string; a: string }[] = [
  {
    q: "What is Noren?",
    a: "Noren is a payment provider for merchants. Their customers pay with stablecoins, Coinbase tokenized stocks or credit against those stocks, and can choose to pay privately. The merchant always receives USDC on Base.",
  },
  {
    q: "How does paying with stocks work?",
    a: "You pick a stock you hold. Noren prices it with the Chainlink feed, a 1inch Aqua maker buys exactly enough of it, and the shop gets USDC, all in one transaction. You keep the rest of your shares.",
  },
  {
    q: "What does “privately” mean?",
    a: "Pay privately spends USDC from Noren's privacy pool with a zero-knowledge proof, so the shop and anyone reading Base see the pool, not you. Paying with USDC, stocks or credit comes from your public wallet, and the app labels which is which on every payment.",
  },
  {
    q: "How does credit against stocks work?",
    a: "You lock a Coinbase stock and get a USDC credit line, up to 66% of its value today and more as you repay on time. Spend it at any Noren checkout or in 3 parts. If the stock falls far enough, part of it is sold to repay the line.",
  },
  {
    q: "How do refunds work?",
    a: "A protected merchant either holds your payment in escrow or stakes a bond against it. Open a dispute in one tap. The merchant has 48 hours to refund or answer, then its named arbiter has 72 hours. If either stays silent you are refunded, so the worst case is 5 days, against about 100 for a card chargeback.",
  },
  {
    q: "What are Gifts?",
    a: "Gift a stock or USDC that opens on a date, when a stock reaches a price, or when a group stocking closes. USDC earns Aave interest while it waits. Secret Santa circles draw names on Base, keep picks sealed, and everyone unwraps together.",
  },
  {
    q: "Why isn't Noren available in the US?",
    a: "Coinbase tokenized stocks are not offered to US persons, so Noren asks every user to confirm they are not one, and blocks US regions where it can tell.",
  },
  {
    q: "Is this real money?",
    a: "Not yet. This build runs on a local fork of Base mainnet: real Base contracts and prices, test funds only. Wallets are labelled as test wallets on every screen.",
  },
];

export default function Help() {
  const router = useRouter();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["top", "bottom"]}>
      <SheetHeader title="Help" onClose={() => router.back()} back />
      <ScrollView contentContainerStyle={{ padding: gutter, paddingBottom: 40 }}>
        <View style={{ marginBottom: 16 }}>
          <Headline parts={TAGLINE} size={26} />
        </View>
        <Card style={{ paddingVertical: 4 }}>
          {QA.map((x, i) => (
            <View key={x.q} style={i > 0 ? s.line : undefined}>
              <Pressable
                onPress={() => {
                  tap();
                  setOpen(open === i ? null : i);
                }}
                accessibilityRole="button"
                accessibilityState={{ expanded: open === i }}
                style={s.q}
              >
                <Text weight="bold" size={15} style={{ flex: 1 }}>
                  {x.q}
                </Text>
                <Ionicons name={open === i ? "chevron-up" : "chevron-down"} size={18} color={color.faint} />
              </Pressable>
              {open === i ? (
                <Text size={14} color={color.dim} style={s.a}>
                  {x.a}
                </Text>
              ) : null}
            </View>
          ))}
        </Card>

        <SectionTitle title="Legal" />
        <Card style={{ paddingVertical: 4 }}>
          <Row title="Terms of use" onPress={() => Linking.openURL(`${WEB}/#/legal/terms`)} />
          <Row title="Privacy notice" onPress={() => Linking.openURL(`${WEB}/#/legal/privacy`)} />
          <Row title="Not offered in the US" onPress={() => Linking.openURL(`${WEB}/#/legal/us`)} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  line: { borderTopWidth: 1, borderTopColor: color.hairline },
  q: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, paddingVertical: 12 },
  a: { lineHeight: 21, paddingBottom: 14 },
});
