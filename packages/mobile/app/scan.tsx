// Scan a Noren QR code: a checkout link, a send-by-link claim, a gift or a circle invite.
import React, { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { Button, SheetHeader, StateBlock, Text } from "../src/ui/kit";
import { color, gutter, radius } from "../src/ui/theme";
import { claimKeyFrom, giftIdFrom, invoiceIdFrom, linkKeyFrom, linkKind, stockingIdFrom } from "../src/lib/links";

export default function Scan() {
  const router = useRouter();
  const [perm, request] = useCameraPermissions();
  const [bad, setBad] = useState<string | null>(null);
  const done = useRef(false);

  function onScan(data: string) {
    if (done.current) return;
    const kind = linkKind(data);
    if (!kind) return setBad(data.slice(0, 60));
    done.current = true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (kind === "pay") router.replace({ pathname: "/invoice/[id]", params: { id: invoiceIdFrom(data)!, link: data } });
    else if (kind === "claim") router.replace({ pathname: "/claim", params: { k: claimKeyFrom(data)! } });
    else if (kind === "gift") router.replace({ pathname: "/gift/[id]", params: { id: giftIdFrom(data, "gift")!, k: linkKeyFrom(data) ?? "" } });
    else if (kind === "stocking") router.replace({ pathname: "/stocking/[id]", params: { id: stockingIdFrom(data)! } });
    else router.replace({ pathname: "/circle/[id]", params: { id: giftIdFrom(data, "circle")!, k: linkKeyFrom(data) ?? "" } });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["top", "bottom"]}>
      <SheetHeader title="Scan" onClose={() => router.back()} />
      <View style={{ flex: 1, padding: gutter, gap: 14 }}>
        {!perm ? null : !perm.granted ? (
          <>
            <StateBlock icon="camera-outline" title="Camera access" body="Noren uses the camera only to read QR codes." />
            <Button title={perm.canAskAgain ? "Allow camera" : "Camera blocked in Settings"} disabled={!perm.canAskAgain} onPress={request} />
          </>
        ) : (
          <>
            <View style={s.frame}>
              <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ["qr"] }} onBarcodeScanned={(r) => onScan(r.data)} />
              <View pointerEvents="none" style={s.target} />
            </View>
            {bad ? <StateBlock tone="warn" icon="alert-circle-outline" title="Not a Noren code" body={bad} /> : <Text size={14} color={color.dim} style={{ textAlign: "center" }}>Checkout · send · gift · circle</Text>}
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  frame: { flex: 1, maxHeight: 460, borderRadius: radius.card, overflow: "hidden", backgroundColor: color.ink, alignItems: "center", justifyContent: "center" },
  target: { width: 220, height: 220, borderRadius: 28, borderWidth: 3, borderColor: color.kaki },
});
