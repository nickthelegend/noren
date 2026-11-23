import React, { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Button, Headline, StateBlock, Text, tap } from "../src/ui/kit";
import { color, radius, shadow } from "../src/ui/theme";
import { useWallet, explainError, walletLabel } from "../src/wallet/WalletProvider";
import { useToast } from "../src/ui/Toast";
import { confirmNotUS, confirmedNotUS, geoCountry, NOT_US_TEXT } from "../src/state/region";
import { PRIVY_APP_ID } from "../src/lib/config";
import { FEATURES, SUBLINE, TAGLINE } from "../src/lib/copy";


type Step = "pitch" | "region" | "wallet";

export default function Onboarding() {
  const router = useRouter();
  const { createTestWallet, slot } = useWallet();
  const toast = useToast();
  const [step, setStep] = useState<Step>("pitch");
  const [country, setCountry] = useState<string | null | undefined>(undefined);
  const [check, setCheck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [privy, setPrivy] = useState(false);

  useEffect(() => {
    geoCountry().then(setCountry);
    confirmedNotUS().then((ok) => ok && setCheck(true));
  }, []);

  async function create() {
    setBusy(true);
    try {
      await createTestWallet();
      router.replace("/(tabs)");
    } catch (e) {
      toast({ kind: "error", text: explainError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={s.root} edges={["top", "bottom"]}>
      <View style={s.header}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Image source={require("../assets/mark.png")} style={s.mark} accessibilityIgnoresInvertColors />
          <Text weight="black" size={24} color={color.ai} style={{ letterSpacing: -0.8 }}>
            Noren
          </Text>
        </View>
        <View style={s.net}>
          <View style={s.dot} />
          <Text size={13} weight="bold" color={color.dim}>
            Base · fork
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingBottom: 16 }}>
        {step === "pitch" ? (
          <View style={{ flex: 1, justifyContent: "center", gap: 22 }}>
            <View style={[s.art, shadow.float]}>
              <Image source={require("../assets/icon.png")} style={{ width: "100%", height: "100%" }} accessibilityLabel="Noren" />
            </View>
            <View style={{ gap: 12 }}>
              <Text size={13} weight="bold" color={color.kakiInk} style={{ letterSpacing: 0.6, textTransform: "uppercase" }}>
                Noren for merchants and their customers
              </Text>
              <Headline parts={TAGLINE} size={38} />
              <Text size={16} color={color.dim} style={{ lineHeight: 23 }}>
                {SUBLINE}
              </Text>
            </View>
            <View style={s.ways}>
              {[
                ["trending-up-outline", "Stocks"],
                ["logo-usd", "USDC"],
                ["layers-outline", "Credit"],
                ["eye-off-outline", "Privately"],
              ].map(([icon, label]) => (
                <View key={label} style={[s.way, label === "Stocks" && { borderColor: color.ai, backgroundColor: color.aiWash }]}>
                  <Ionicons name={icon as any} size={20} color={color.ai} />
                  <Text size={12} weight="bold" numberOfLines={1}>
                    {label}
                  </Text>
                </View>
              ))}
            </View>
            <View style={s.features}>
              {[
                ["shield-checkmark-outline", FEATURES.protect.title, FEATURES.protect.body],
                ["gift-outline", FEATURES.gifts.title, FEATURES.gifts.body],
              ].map(([icon, title, body]) => (
                <View key={title} style={s.feature}>
                  <Ionicons name={icon as any} size={20} color={color.kakiInk} />
                  <View style={{ flex: 1 }}>
                    <Text size={14} weight="bold">
                      {title}
                    </Text>
                    <Text size={13} color={color.dim}>
                      {body}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        ) : step === "region" ? (
          <View style={{ flex: 1, justifyContent: "center", gap: 18 }}>
            {country === "US" ? (
              <>
                <Headline parts={["Noren isn't available in the ", "United States", "."]} size={30} />
                <StateBlock tone="bad" icon="globe-outline" title="Not offered in the US" body="Paying with or borrowing against tokenized stocks isn't offered to people in the US. Nothing was sent or stored." />
              </>
            ) : (
              <>
                <Headline parts={["Before you ", "continue", "."]} size={34} />
                <Text size={16} color={color.dim} style={{ lineHeight: 23 }}>
                  Coinbase tokenized stocks are not offered to US persons, so Noren is not available to people who live in, or are citizens or residents of, the United States.
                </Text>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: check }}
                  onPress={() => {
                    tap();
                    setCheck(!check);
                  }}
                  style={[s.check, check && { borderColor: color.ai, backgroundColor: color.aiWash }]}
                >
                  <View style={[s.box, check && { backgroundColor: color.ai, borderColor: color.ai }]}>{check ? <Ionicons name="checkmark" size={16} color="#fffdf8" /> : null}</View>
                  <Text size={15} weight="medium" style={{ flex: 1, lineHeight: 21 }}>
                    {NOT_US_TEXT}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        ) : (
          <View style={{ flex: 1, justifyContent: "center", gap: 14 }}>
            <Headline parts={["Your ", "wallet", "."]} size={36} />
            <Pressable onPress={create} disabled={busy} accessibilityRole="button" style={[s.option, s.optionOn]}>
              <View style={[s.optIcon, { backgroundColor: color.ai }]}>
                <Ionicons name="key-outline" size={20} color="#fffdf8" />
              </View>
              <View style={{ flex: 1 }}>
                <Text weight="bold" size={16}>
                  {walletLabel(slot)}
                </Text>
                <Text size={13} color={color.dim}>
                  A key made on this phone, kept in secure storage
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={color.ai} />
            </Pressable>
            <Pressable onPress={() => setPrivy(true)} accessibilityRole="button" style={s.option}>
              <View style={[s.optIcon, { backgroundColor: color.box2 }]}>
                <Ionicons name="mail-outline" size={20} color={color.ai} />
              </View>
              <View style={{ flex: 1 }}>
                <Text weight="bold" size={16}>
                  Privy (email or passkey)
                </Text>
                <Text size={13} color={color.dim}>
                  {PRIVY_APP_ID ? "Not integrated in this build" : "Setup required: EXPO_PUBLIC_PRIVY_APP_ID"}
                </Text>
              </View>
            </Pressable>
            {privy ? (
              <StateBlock
                tone="warn"
                icon="construct-outline"
                title="Setup required"
                body={PRIVY_APP_ID ? "This build doesn't include the Privy SDK yet. Use the test wallet on the Base fork." : "EXPO_PUBLIC_PRIVY_APP_ID is not set. Use the test wallet on the Base fork."}
              />
            ) : null}
          </View>
        )}
      </ScrollView>

      <View style={{ paddingHorizontal: 24, gap: 10, paddingBottom: 8 }}>
        <View style={s.dots}>
          {(["pitch", "region", "wallet"] as Step[]).map((k) => (
            <View key={k} style={[s.pageDot, k === step && { width: 22, backgroundColor: color.ai }]} />
          ))}
        </View>
        {step === "pitch" ? (
          <Button testID="start" title="Get started" onPress={() => setStep("region")} />
        ) : step === "region" ? (
          country === "US" ? null : (
            <Button
              testID="not-us"
              title="Continue"
              disabled={!check || country === undefined}
              hint={country === undefined ? "Checking your region…" : "Tick the box to continue."}
              onPress={async () => {
                await confirmNotUS().catch(() => {});
                setStep("wallet");
              }}
            />
          )
        ) : (
          <Button testID="create-wallet" title="Create test wallet" kind="kaki" icon="key-outline" loading={busy} onPress={create} />
        )}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.canvas },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 24, paddingTop: 8, minHeight: 52 },
  mark: { width: 34, height: 34, borderRadius: 10 },
  net: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: color.card, borderWidth: 1, borderColor: color.hairline, paddingHorizontal: 12, height: 32, borderRadius: 16 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: color.ok },
  art: { width: 96, height: 96, borderRadius: 26, overflow: "hidden", alignSelf: "flex-start" },
  ways: { flexDirection: "row", gap: 8 },
  features: { gap: 10, paddingTop: 4 },
  feature: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  way: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12, minHeight: 68, borderRadius: radius.surface, backgroundColor: color.card, borderWidth: 1, borderColor: color.hairline },
  check: { flexDirection: "row", gap: 12, alignItems: "flex-start", padding: 16, borderRadius: radius.surface, borderWidth: 1, borderColor: color.hairline2, backgroundColor: color.card, minHeight: 56 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: color.hairline2, alignItems: "center", justifyContent: "center", marginTop: 1 },
  option: { flexDirection: "row", alignItems: "center", gap: 14, padding: 16, borderRadius: radius.surface, borderWidth: 1, borderColor: color.hairline, backgroundColor: color.card, minHeight: 72 },
  optionOn: { borderColor: color.ai, borderWidth: 1.5 },
  optIcon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  dots: { flexDirection: "row", gap: 6, marginBottom: 8 },
  pageDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color.hairline2 },
});
