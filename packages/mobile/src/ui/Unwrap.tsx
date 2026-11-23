// The unwrap moment (react-native-reanimated). Screens mount it ONLY after the open / claim / unwrap transaction's
// receipt came back with status success, never before, so it celebrates something that already happened on-chain.
// With Reduce Motion on, it shows the final state without movement.
import React, { useEffect } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { Art } from "./Art";
import { hasArt } from "./Art";
import { Button, Text, TxHash } from "./kit";
import { color, radius, shadow } from "./theme";

const BITS = 14;
const BIT_COLORS = [color.kaki, color.ai, "#f2c14e", color.ok, color.kakiInk, color.ai2];

export function UnwrapReveal({ title, amount, sub, tx, onDone }: { title: string; amount: string; sub?: string; tx?: string; onDone: () => void }) {
  const reduce = useReducedMotion();
  const box = useSharedValue(reduce ? 1 : 0);
  const lid = useSharedValue(reduce ? 1 : 0);
  const burst = useSharedValue(reduce ? 1 : 0);
  const text = useSharedValue(reduce ? 1 : 0);

  useEffect(() => {
    if (reduce) return;
    const m = ReduceMotion.System;
    box.value = withSequence(withSpring(1, { damping: 9, stiffness: 160, reduceMotion: m }), withTiming(1.06, { duration: 140, reduceMotion: m }), withSpring(1, { reduceMotion: m }));
    lid.value = withDelay(520, withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic), reduceMotion: m }));
    burst.value = withDelay(640, withTiming(1, { duration: 900, easing: Easing.out(Easing.quad), reduceMotion: m }));
    text.value = withDelay(820, withTiming(1, { duration: 380, easing: Easing.out(Easing.cubic), reduceMotion: m }));
    const t = setTimeout(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}), 640);
    return () => clearTimeout(t);
  }, [reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  const boxStyle = useAnimatedStyle(() => ({ transform: [{ scale: 0.4 + 0.6 * box.value }], opacity: Math.min(1, box.value * 1.4) }));
  const lidStyle = useAnimatedStyle(() => ({ transform: [{ translateY: -70 * lid.value }, { rotate: `${-24 * lid.value}deg` }], opacity: 1 - lid.value * 0.85 }));
  const textStyle = useAnimatedStyle(() => ({ opacity: text.value, transform: [{ translateY: 16 * (1 - text.value) }] }));

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onDone} statusBarTranslucent>
      <View style={s.scrim} accessibilityViewIsModal>
        <View style={[s.card, shadow.float]}>
          <View style={s.stage}>
            {Array.from({ length: BITS }).map((_, i) => (
              <Bit key={i} i={i} burst={burst} />
            ))}
            <Animated.View style={boxStyle}>
              {hasArt("gift-box") ? (
                <Art name="gift-box" size={132} />
              ) : (
                <View style={s.box}>
                  <Animated.View style={[s.lid, lidStyle]}>
                    <View style={s.ribbonH} />
                  </Animated.View>
                  <View style={s.ribbonV} />
                  <Ionicons name="sparkles" size={30} color="#fffdf8" style={{ position: "absolute", bottom: 18 }} />
                </View>
              )}
            </Animated.View>
          </View>
          <Animated.View style={[{ alignItems: "center", gap: 6 }, textStyle]}>
            <Text weight="bold" size={15} color={color.kakiInk}>
              {title}
            </Text>
            <Text weight="bold" size={32} mono style={{ textAlign: "center" }} adjustsFontSizeToFit numberOfLines={1}>
              {amount}
            </Text>
            {sub ? (
              <Text size={14} color={color.dim} style={{ textAlign: "center" }}>
                {sub}
              </Text>
            ) : null}
            {tx ? <TxHash hash={tx} label="Tx" /> : null}
          </Animated.View>
          <Button title="Done" onPress={onDone} style={{ alignSelf: "stretch", marginTop: 6 }} />
        </View>
        <Pressable style={StyleSheet.absoluteFill} onPress={onDone} accessibilityLabel="Close" />
      </View>
    </Modal>
  );
}

function Bit({ i, burst }: { i: number; burst: { value: number } }) {
  const angle = (i / BITS) * Math.PI * 2;
  const dist = 90 + (i % 3) * 22;
  const st = useAnimatedStyle(() => ({
    opacity: burst.value === 0 ? 0 : 1 - burst.value * 0.9,
    transform: [{ translateX: Math.cos(angle) * dist * burst.value }, { translateY: Math.sin(angle) * dist * burst.value - 20 * burst.value }, { scale: 1 - burst.value * 0.4 }],
  }));
  return <Animated.View style={[s.bit, { backgroundColor: BIT_COLORS[i % BIT_COLORS.length], borderRadius: i % 2 ? 2 : 6 }, st]} />;
}

const s = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: color.scrim, alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 380, backgroundColor: color.card, borderRadius: radius.card, padding: 22, alignItems: "center", gap: 14, zIndex: 2 },
  stage: { width: 220, height: 190, alignItems: "center", justifyContent: "center" },
  box: { width: 112, height: 96, borderRadius: 18, backgroundColor: color.kaki, alignItems: "center", justifyContent: "flex-start" },
  lid: { position: "absolute", top: -18, left: -8, right: -8, height: 30, borderRadius: 10, backgroundColor: color.kakiInk, alignItems: "center" },
  ribbonH: { width: 20, height: 30, backgroundColor: color.ai },
  ribbonV: { width: 20, height: 96, backgroundColor: color.ai },
  bit: { position: "absolute", width: 10, height: 10 },
});
