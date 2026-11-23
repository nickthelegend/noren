import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { Text } from "./kit";
import { color, shadow } from "./theme";
import { short } from "../lib/format";

type Toast = { kind: "ok" | "error"; text: string; tx?: string };
const Ctx = createContext<(t: Toast) => void>(() => {});

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const insets = useSafeAreaInsets();

  const hide = useCallback(() => Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setToast(null)), [anim]);
  const show = useCallback(
    (t: Toast) => {
      Haptics.notificationAsync(t.kind === "ok" ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error).catch(() => {});
      setToast(t);
      if (timer.current) clearTimeout(timer.current);
      Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 8 }).start();
      timer.current = setTimeout(hide, t.kind === "ok" ? 3500 : 7000);
    },
    [anim, hide],
  );

  return (
    <Ctx.Provider value={show}>
      {children}
      {toast ? (
        <Animated.View
          pointerEvents="box-none"
          style={[s.wrap, { top: insets.top + 8, opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }] }]}
        >
          <Pressable onPress={hide} accessibilityRole="alert" style={[s.toast, shadow.float]}>
            <Ionicons name={toast.kind === "ok" ? "checkmark-circle" : "alert-circle"} size={22} color={toast.kind === "ok" ? color.ok : color.bad} />
            <View style={{ flex: 1 }}>
              <Text size={14} weight="medium">
                {toast.text}
              </Text>
              {toast.tx ? (
                <Text size={12} mono color={color.faint}>
                  tx {short(toast.tx, 10)}
                </Text>
              ) : null}
            </View>
          </Pressable>
        </Animated.View>
      ) : null}
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

const s = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16 },
  toast: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: color.card, borderRadius: 18, borderWidth: 1, borderColor: color.hairline, padding: 14 },
});
