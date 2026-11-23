// Real logos for tokens, chains and protocols, the same self-hosted files Noren web uses (packages/web/public/logos,
// sources in its SOURCES.md; synced by scripts/sync-logos.mjs). Anything without a file is a neutral circle with its
// initials, never an invented logo.
import React from "react";
import { Image, View } from "react-native";
import { SvgCss } from "react-native-svg/css";
import { LOGO_SVG } from "./logos.data";
import { Text } from "./kit";
import { color } from "./theme";

const PNG: Record<string, number> = {
  TSLA: require("../../assets/logos/tsla.png"),
  GOOGL: require("../../assets/logos/googl.png"),
  AMZN: require("../../assets/logos/amzn.png"),
  META: require("../../assets/logos/meta.png"),
};
/** Background and padding per logo, as packages/web/src/logos.tsx sets them. */
const SPEC: Record<string, { bg?: string; pad?: number }> = {
  ETH: { bg: "#eceefb", pad: 0.17 },
  NVDA: { bg: "#fff", pad: 0.09 },
  TSLA: { bg: "#171a20", pad: 0.24 },
  AAPL: { bg: "#fff", pad: 0.2 },
  MSFT: { bg: "#fff", pad: 0.25 },
  GOOGL: { bg: "#fff", pad: 0.16 },
  META: { bg: "#fff", pad: 0.13 },
  CHAINLINK: { bg: "#fff", pad: 0.18 },
  "1INCH": { bg: "#fff", pad: 0.12 },
};

export function Mark({ id, size = 36 }: { id: string; size?: number }) {
  // "NVDAc" (Coinbase's ticker suffix) uses the NVDA logo.
  const up = id.toUpperCase();
  const key = LOGO_SVG[up] || PNG[up] ? up : up.replace(/C$/, "");
  const spec = SPEC[key] ?? {};
  const pad = Math.round(size * (spec.pad ?? 0));
  const box = { width: size, height: size, borderRadius: size / 2, overflow: "hidden" as const, backgroundColor: spec.bg ?? "transparent", alignItems: "center" as const, justifyContent: "center" as const, borderWidth: spec.bg === "#fff" ? 1 : 0, borderColor: color.hairline };
  if (LOGO_SVG[key])
    return (
      <View style={box} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <SvgCss xml={LOGO_SVG[key]} width={size - pad * 2} height={size - pad * 2} />
      </View>
    );
  if (PNG[key])
    return (
      <View style={box} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Image source={PNG[key]} style={{ width: size - pad * 2, height: size - pad * 2 }} resizeMode="contain" />
      </View>
    );
  const init = id.replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase() || "?";
  return (
    <View style={[box, { backgroundColor: color.aiWash }]} accessibilityElementsHidden>
      <Text weight="bold" size={Math.max(12, size * 0.34)} color={color.ai}>
        {init}
      </Text>
    </View>
  );
}
