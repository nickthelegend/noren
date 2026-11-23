import React, { useEffect } from "react";
import { View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { useFonts } from "expo-font";
// One file per weight (the packages' index would bundle every weight).
import { Urbanist_500Medium } from "@expo-google-fonts/urbanist/500Medium";
import { Urbanist_600SemiBold } from "@expo-google-fonts/urbanist/600SemiBold";
import { Urbanist_700Bold } from "@expo-google-fonts/urbanist/700Bold";
import { Urbanist_800ExtraBold } from "@expo-google-fonts/urbanist/800ExtraBold";
import { SpaceMono_400Regular } from "@expo-google-fonts/space-mono/400Regular";
import { SpaceMono_700Bold } from "@expo-google-fonts/space-mono/700Bold";
import { InstrumentSerif_400Regular_Italic } from "@expo-google-fonts/instrument-serif/400Regular_Italic";
import { WalletProvider } from "../src/wallet/WalletProvider";
import { AppProvider } from "../src/state/AppProvider";
import { ToastProvider } from "../src/ui/Toast";
import { TourProvider } from "../src/ui/Tour";
import { color } from "../src/ui/theme";

SplashScreen.preventAutoHideAsync().catch(() => {});

const sheet = { presentation: "modal" as const, animation: "slide_from_bottom" as const };

export default function RootLayout() {
  const [loaded] = useFonts({
    Urbanist_500Medium,
    Urbanist_600SemiBold,
    Urbanist_700Bold,
    Urbanist_800ExtraBold,
    SpaceMono_400Regular,
    SpaceMono_700Bold,
    InstrumentSerif_400Regular_Italic,
  });
  useEffect(() => {
    if (loaded) SplashScreen.hideAsync().catch(() => {});
  }, [loaded]);
  if (!loaded) return <View style={{ flex: 1, backgroundColor: color.canvas }} />;

  return (
    <SafeAreaProvider>
      <WalletProvider>
        <AppProvider>
          <ToastProvider>
            <TourProvider>
              <StatusBar style="dark" />
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.canvas }, animation: "slide_from_right" }}>
                <Stack.Screen name="index" options={{ animation: "none" }} />
                <Stack.Screen name="onboarding" options={{ animation: "fade" }} />
                <Stack.Screen name="(tabs)" options={{ animation: "fade" }} />
                <Stack.Screen name="invoice/[id]" options={sheet} />
                <Stack.Screen name="protected" options={sheet} />
                <Stack.Screen name="scan" options={sheet} />
                <Stack.Screen name="send" options={sheet} />
                <Stack.Screen name="claim" options={sheet} />
                <Stack.Screen name="gift/new" options={sheet} />
                <Stack.Screen name="gift/[id]" options={sheet} />
                <Stack.Screen name="circle/new" options={sheet} />
                <Stack.Screen name="gift/market" options={sheet} />
                <Stack.Screen name="stocking/new" options={sheet} />
              </Stack>
            </TourProvider>
          </ToastProvider>
        </AppProvider>
      </WalletProvider>
    </SafeAreaProvider>
  );
}
