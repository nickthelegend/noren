// A 1080×1350 share image per gift (WhatsApp / Telegram / X): the art, the amount, "opens <date>", the claim QR and
// link. Rendered off-screen at 360×450 dp, captured at 1080×1350 px with react-native-view-shot and handed to the
// system share sheet with expo-sharing. Only real gift data goes on it; without the link key there is no QR.
import React, { useRef } from "react";
import { Image, StyleSheet, View } from "react-native";
import { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import QRCode from "react-native-qrcode-svg";
import { Art } from "./Art";
import type { ArtName } from "./art.data";
import { Text } from "./kit";
import { Mark } from "./Logo";
import { color } from "./theme";

export type ShareCardData = { art: ArtName; amount: string; sym: string; headline: string; line: string; link?: string | null };

export function useShareCard() {
  const ref = useRef<View>(null);
  const share = async () => {
    if (!(await Sharing.isAvailableAsync())) throw new Error("Sharing isn't available on this device");
    const uri = await captureRef(ref, { format: "png", width: 1080, height: 1350, quality: 1, result: "tmpfile" });
    await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: "Share the gift", UTI: "public.png" });
  };
  return { ref, share };
}

/** Mount once per screen; it stays off-screen. */
export const ShareCard = React.forwardRef<View, { data: ShareCardData }>(function ShareCard({ data }, ref) {
  return (
    <View pointerEvents="none" style={s.offscreen} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View ref={ref} collapsable={false} style={s.card}>
        <View style={s.top}>
          <Image source={require("../../assets/mark.png")} style={s.mark} />
          <Text weight="black" size={20} color={color.ai}>
            Noren
          </Text>
          <View style={{ flex: 1 }} />
          <Text size={12} weight="bold" color={color.faint}>
            Gift · Base
          </Text>
        </View>
        <View style={s.art}>
          <Art name={data.art} size={150} />
        </View>
        <Text weight="bold" size={15} color={color.kakiInk} style={{ textAlign: "center" }}>
          {data.headline}
        </Text>
        <View style={s.amountRow}>
          <Mark id={data.sym} size={30} />
          <Text weight="bold" size={30} mono numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1 }}>
            {data.amount}
          </Text>
        </View>
        <Text size={15} weight="bold" color={color.dim} style={{ textAlign: "center" }}>
          {data.line}
        </Text>
        {data.link ? (
          <View style={s.qrRow}>
            <View style={s.qr}>
              <QRCode value={data.link} size={84} color={color.ai} backgroundColor="#fffdf8" />
            </View>
            <Text size={11} mono color={color.faint} style={{ flex: 1 }} numberOfLines={3}>
              Scan in Noren to claim. Whoever has this code can claim the gift.
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
});

const s = StyleSheet.create({
  offscreen: { position: "absolute", left: -4000, top: 0 },
  card: { width: 360, height: 450, backgroundColor: color.canvas, padding: 22, gap: 10, justifyContent: "space-between" },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  mark: { width: 26, height: 26, borderRadius: 7 },
  art: { alignItems: "center", justifyContent: "center", minHeight: 40, flexGrow: 1 },
  amountRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  qrRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: color.card, borderRadius: 16, padding: 10, borderWidth: 1, borderColor: color.hairline },
  qr: { backgroundColor: "#fffdf8" },
});
