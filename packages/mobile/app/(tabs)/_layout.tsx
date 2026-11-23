import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Tabs, Redirect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { Text, tap } from "../../src/ui/kit";
import { color, shadow } from "../../src/ui/theme";
import { useWallet } from "../../src/wallet/WalletProvider";
import { useApp } from "../../src/state/AppProvider";

const TABS: Record<string, { label: string; on: keyof typeof Ionicons.glyphMap; off: keyof typeof Ionicons.glyphMap }> = {
  index: { label: "Home", on: "home", off: "home-outline" },
  pay: { label: "Pay", on: "scan-circle", off: "scan-circle-outline" },
  gifts: { label: "Gifts", on: "gift", off: "gift-outline" },
  disputes: { label: "Disputes", on: "shield-checkmark", off: "shield-checkmark-outline" },
};

/** Floating pill tab bar: paper pill on linen, the active tab an indigo pill with its label. */
function TabBar({ state, navigation }: any) {
  const insets = useSafeAreaInsets();
  const { protectedPayments } = useApp();
  const bottom = Math.max(insets.bottom, 12) + 4;
  const open = (protectedPayments ?? []).filter((p) => p.state === "Disputed" || p.state === "Contested").length;
  return (
    <>
      <LinearGradient pointerEvents="none" colors={["rgba(244,239,228,0)", "rgba(244,239,228,0.94)", color.canvas]} locations={[0, 0.55, 1]} style={[s.fade, { height: bottom + 92 }]} />
      <View pointerEvents="box-none" style={[s.wrap, { bottom }]}>
        <View style={[s.bar, shadow.float]}>
          {state.routes.map((route: any, i: number) => {
            const focused = state.index === i;
            const t = TABS[route.name] ?? { label: route.name, on: "ellipse", off: "ellipse-outline" };
            return (
              <Pressable
                key={route.key}
                testID={`tab-${route.name}`}
                accessibilityRole="tab"
                accessibilityLabel={t.label}
                accessibilityState={{ selected: focused }}
                onPress={() => {
                  tap();
                  if (!focused) navigation.navigate(route.name);
                }}
                style={[s.tab, focused && s.active]}
              >
                <Ionicons name={focused ? t.on : t.off} size={21} color={focused ? "#fffdf8" : color.dim} />
                {focused ? (
                  <Text weight="bold" size={13} color="#fffdf8" numberOfLines={1}>
                    {t.label}
                  </Text>
                ) : null}
                {route.name === "disputes" && open > 0 ? <View style={s.badge} /> : null}
              </Pressable>
            );
          })}
        </View>
      </View>
    </>
  );
}

export default function TabsLayout() {
  const { ready, address } = useWallet();
  if (ready && !address) return <Redirect href="/onboarding" />;
  return (
    <Tabs tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: color.canvas } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="pay" />
      <Tabs.Screen name="gifts" />
      <Tabs.Screen name="disputes" />
    </Tabs>
  );
}

const s = StyleSheet.create({
  wrap: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  fade: { position: "absolute", left: 0, right: 0, bottom: 0 },
  bar: { flexDirection: "row", gap: 4, backgroundColor: color.card, borderRadius: 999, padding: 6, borderWidth: 1, borderColor: color.hairline },
  tab: { minWidth: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6, paddingHorizontal: 14 },
  active: { backgroundColor: color.ai, paddingHorizontal: 18 },
  badge: { position: "absolute", top: 10, right: 12, width: 8, height: 8, borderRadius: 4, backgroundColor: color.kaki },
});
