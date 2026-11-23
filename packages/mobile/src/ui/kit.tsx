import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  ScrollViewProps,
  StyleProp,
  StyleSheet,
  Text as RNText,
  TextInput,
  TextInputProps,
  TextProps,
  TextStyle,
  View,
  ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { color, font, gutter, radius, shadow } from "./theme";
import { short } from "../lib/format";

/** Room the floating tab bar takes at the bottom of a tab screen. */
export const TAB_BAR_HEIGHT = 64;
export function useTabBarSpace() {
  const insets = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + Math.max(insets.bottom, 12) + 28;
}

type Weight = "regular" | "medium" | "bold" | "black";
export const tap = () => Haptics.selectionAsync().catch(() => {});

export function Text({
  weight = "regular",
  size = 15,
  color: c = color.ink,
  mono,
  serif,
  style,
  ...rest
}: TextProps & { weight?: Weight; size?: number; color?: string; mono?: boolean; serif?: boolean }) {
  const sz = Math.max(size, 12);
  const family = serif ? font.serif : mono ? (weight === "bold" || weight === "black" ? font.monoBold : font.mono) : font[weight];
  return (
    <RNText
      maxFontSizeMultiplier={sz >= 28 ? 1.2 : 1.6}
      {...rest}
      style={[{ fontFamily: family, fontSize: mono ? sz * 0.92 : sz, color: c, letterSpacing: mono ? 0 : sz >= 28 ? -sz * 0.03 : -0.1 }, style]}
    />
  );
}

/**
 * A headline with one emphasised word in Instrument Serif italic, as on Noren's web brand:
 * <Headline size={34} parts={["Stablecoins, stocks or credit — ", "privately", "."]} /> (odd parts are emphasised).
 */
export function Headline({ parts, size = 32, c = color.ink, center }: { parts: string[]; size?: number; c?: string; center?: boolean }) {
  return (
    <RNText
      accessibilityRole="header"
      maxFontSizeMultiplier={1.2}
      style={{ fontFamily: font.bold, fontSize: size, lineHeight: size * 1.1, letterSpacing: -size * 0.035, color: c, textAlign: center ? "center" : "left" }}
    >
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <RNText key={i} style={{ fontFamily: font.serif, fontSize: size * 1.08, letterSpacing: -size * 0.01, color: color.kakiInk }}>
            {p}
          </RNText>
        ) : (
          p
        ),
      )}
    </RNText>
  );
}

/** Animates a number from its last value to the new one (skipped with Reduce Motion). */
export function useCountUp(target: number, ms = 650) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    let raf = 0;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      const start = from.current;
      if (reduce || start === target) {
        from.current = target;
        setShown(target);
        return;
      }
      const t0 = Date.now();
      const tick = () => {
        const k = Math.min(1, (Date.now() - t0) / ms);
        setShown(start + (target - start) * (1 - Math.pow(1 - k, 4)));
        if (k < 1) raf = requestAnimationFrame(tick);
        else from.current = target;
      };
      raf = requestAnimationFrame(tick);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      from.current = target;
    };
  }, [target, ms]);
  return shown;
}

/** A dollar amount that counts up, cents dimmed. */
export function Money({ value, size = 44, color: c = color.ink, prefix = "$" }: { value: number; size?: number; color?: string; prefix?: string }) {
  const v = useCountUp(value);
  const [whole, cents] = v.toFixed(2).split(".");
  const w = Number(whole).toLocaleString("en-US");
  return (
    <RNText
      maxFontSizeMultiplier={1.15}
      adjustsFontSizeToFit
      numberOfLines={1}
      accessibilityLabel={`${prefix}${value.toFixed(2)}`}
      style={{ fontFamily: font.bold, fontSize: size, color: c, letterSpacing: -size * 0.04, fontVariant: ["tabular-nums"] }}
    >
      <RNText style={{ fontSize: size * 0.62, opacity: 0.55 }}>{prefix}</RNText>
      {w}
      <RNText style={{ opacity: 0.4 }}>.{cents}</RNText>
    </RNText>
  );
}

export function Card({ style, children, flat }: { style?: StyleProp<ViewStyle>; children: React.ReactNode; flat?: boolean }) {
  return <View style={[s.card, !flat && shadow.card, style]}>{children}</View>;
}

/** A tinted inset box inside a card (quote rows, inputs). */
export function Box({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  return <View style={[s.box, style]}>{children}</View>;
}

type BtnKind = "ink" | "kaki" | "paper" | "ghost" | "bad";
export function Button({
  title,
  onPress,
  kind = "ink",
  loading,
  disabled,
  icon,
  style,
  testID,
  hint,
  small,
}: {
  title: string;
  onPress?: () => void;
  kind?: BtnKind;
  loading?: boolean;
  disabled?: boolean;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Shown under a disabled button: why it can't be pressed yet. */
  hint?: string;
  small?: boolean;
}) {
  const off = !!disabled && !loading;
  const bg = off ? color.box2 : { ink: color.ai, kaki: color.kaki, paper: color.card, ghost: "transparent", bad: color.bad }[kind];
  const fg = off ? color.faint : kind === "paper" || kind === "ghost" ? color.ai : "#fffdf8";
  const button = (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      accessibilityHint={off ? hint : undefined}
      disabled={disabled || loading}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress?.();
      }}
      style={({ pressed }) => [
        s.btn,
        small && { height: 44, paddingHorizontal: 16 },
        { backgroundColor: bg, opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        (kind === "paper" || kind === "ghost") && { borderWidth: 1, borderColor: color.hairline2 },
        kind === "ink" && !off && s.inkGlow,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {icon ? <Ionicons name={icon} size={small ? 16 : 18} color={fg} /> : null}
          <Text weight="bold" size={small ? 14 : 16} color={fg} numberOfLines={1}>
            {title}
          </Text>
        </View>
      )}
    </Pressable>
  );
  if (!off || !hint) return button;
  return (
    <View style={{ alignSelf: "stretch" }}>
      {button}
      <View style={s.hintRow}>
        <View style={s.hintDot} />
        <Text size={13} color={color.dim} style={{ flex: 1, lineHeight: 18 }}>
          {hint}
        </Text>
      </View>
    </View>
  );
}

/** Selectable chip (reason codes, assets, filters). */
export function Chip({ label, active, onPress, icon }: { label: string; active?: boolean; onPress?: () => void; icon?: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
      hitSlop={4}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={[s.chip, active ? { backgroundColor: color.ai, borderColor: color.ai } : null]}
    >
      {icon}
      <Text weight="medium" size={14} color={active ? "#fffdf8" : color.ink}>
        {label}
      </Text>
    </Pressable>
  );
}

/** A segmented control in a pill track; the active segment is an indigo pill (Noren's tab pill). */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <View style={s.seg} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.id === value;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              tap();
              onChange(o.id);
            }}
            style={[s.segBtn, on && s.segOn]}
          >
            <Text weight="bold" size={14} color={on ? "#fffdf8" : color.dim} numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A tab screen: safe area, a header, and room for the floating tab bar. */
export function Screen({
  title,
  right,
  children,
  scrollProps,
  header,
}: {
  title?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
  scrollProps?: ScrollViewProps;
  header?: React.ReactNode;
}) {
  const bottom = useTabBarSpace();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.canvas }} edges={["top"]}>
      <ScrollView
        {...scrollProps}
        contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: 6, paddingBottom: bottom }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {header ?? (title ? <ScreenHeader title={title} right={right} /> : null)}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function ScreenHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 52, marginBottom: 10 }}>
      <Text weight="bold" size={30} accessibilityRole="header" style={{ flex: 1 }} numberOfLines={1}>
        {title}
      </Text>
      {right}
    </View>
  );
}

/** Top bar of a modal sheet: a grabber, a close or back control, a centred title. */
export function SheetHeader({ title, sub, onClose, back }: { title: string; sub?: string; onClose: () => void; back?: boolean }) {
  return (
    <View>
      <View style={s.grabber} />
      <View style={s.sheetTop}>
        <IconButton icon={back ? "chevron-back" : "chevron-down"} label={back ? "Back" : "Close"} onPress={onClose} />
        <View style={{ alignItems: "center", flex: 1 }}>
          <Text weight="bold" size={17} numberOfLines={1}>
            {title}
          </Text>
          {sub ? (
            <Text size={12} color={color.faint} numberOfLines={1}>
              {sub}
            </Text>
          ) : null}
        </View>
        <View style={{ width: 44 }} />
      </View>
    </View>
  );
}

export function IconButton({ icon, label, onPress, tone = "paper" }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress?: () => void; tone?: "paper" | "ink" }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={() => {
        tap();
        onPress?.();
      }}
      style={({ pressed }) => [s.iconBtn, tone === "ink" && { backgroundColor: color.ai, borderColor: color.ai }, pressed && { opacity: 0.7 }]}
    >
      <Ionicons name={icon} size={20} color={tone === "ink" ? "#fffdf8" : color.ai} />
    </Pressable>
  );
}

/** Empty, error or Setup-required block: an icon, what happened in one line, one action. */
export function StateBlock({
  icon,
  title,
  body,
  action,
  onAction,
  tone = "muted",
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body?: string;
  action?: string;
  onAction?: () => void;
  tone?: "muted" | "bad" | "warn";
}) {
  const c = tone === "bad" ? color.bad : tone === "warn" ? color.kakiInk : color.ai;
  const wash = tone === "bad" ? color.badWash : tone === "warn" ? color.kakiWash : color.aiWash;
  return (
    <View style={[s.state, { borderColor: tone === "muted" ? color.hairline : c + "40" }]} accessibilityRole="summary">
      <View style={[s.stateIcon, { backgroundColor: wash }]}>
        <Ionicons name={icon} size={20} color={c} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text weight="bold" size={15}>
          {title}
        </Text>
        {body ? (
          <Text size={13} color={color.dim} style={{ lineHeight: 18 }}>
            {body}
          </Text>
        ) : null}
      </View>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button" style={s.stateAction}>
          <Text weight="bold" size={14} color={color.kakiInk}>
            {action}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** "Setup required: …" exactly as the error says, never a fake value. */
export function SetupRequired({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const text = message.replace(/^Setup required:\s*/i, "");
  return <StateBlock tone="warn" icon="construct-outline" title="Setup required" body={text} action={onRetry ? "Retry" : undefined} onAction={onRetry} />;
}

export function ErrorBlock({ message, onRetry }: { message: string; onRetry?: () => void }) {
  if (/^Setup required/i.test(message)) return <SetupRequired message={message} onRetry={onRetry} />;
  return <StateBlock tone="bad" icon="alert-circle-outline" title="Something went wrong" body={message} action={onRetry ? "Retry" : undefined} onAction={onRetry} />;
}

export function Tag({ label, tone = "muted" }: { label: string; tone?: "muted" | "ai" | "kaki" | "ok" | "bad" }) {
  const c = { muted: color.dim, ai: color.ai, kaki: color.kakiInk, ok: color.ok, bad: color.bad }[tone];
  const bg = { muted: color.box2, ai: color.aiWash, kaki: color.kakiWash, ok: color.okWash, bad: color.badWash }[tone];
  return (
    <View style={[s.tag, { backgroundColor: bg }]}>
      <Text weight="bold" size={12} color={c} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function Row({
  title,
  meta,
  right,
  rightMeta,
  icon,
  onPress,
  rightColor,
  monoRight,
}: {
  title: string;
  meta?: string;
  right?: string;
  rightMeta?: string;
  icon?: React.ReactNode;
  onPress?: () => void;
  rightColor?: string;
  monoRight?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? "button" : undefined}
      style={({ pressed }) => [s.row, pressed && onPress ? { opacity: 0.65 } : null]}
    >
      {icon}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text weight="medium" size={15} numberOfLines={1}>
          {title}
        </Text>
        {meta ? (
          <Text size={13} color={color.faint} style={{ marginTop: 2 }} numberOfLines={1}>
            {meta}
          </Text>
        ) : null}
      </View>
      <View style={{ alignItems: "flex-end", maxWidth: "48%" }}>
        {right ? (
          <Text weight="bold" size={15} mono={monoRight} color={rightColor ?? color.ink} numberOfLines={1}>
            {right}
          </Text>
        ) : null}
        {rightMeta ? (
          <Text size={13} color={color.faint} style={{ marginTop: 2 }} numberOfLines={1}>
            {rightMeta}
          </Text>
        ) : null}
      </View>
      {onPress ? <Ionicons name="chevron-forward" size={16} color={color.faint} /> : null}
    </Pressable>
  );
}

/** Label / value line for receipts and quotes. */
export function KV({ k, v, mono, tone }: { k: string; v: string; mono?: boolean; tone?: string }) {
  return (
    <View style={s.kv}>
      <Text size={14} color={color.dim} style={{ flexShrink: 0 }}>
        {k}
      </Text>
      <Text size={14} weight="bold" mono={mono} color={tone ?? color.ink} style={{ flexShrink: 1, textAlign: "right" }} numberOfLines={2}>
        {v}
      </Text>
    </View>
  );
}

export function Stat({ label, value, tone, mono }: { label: string; value: string; tone?: string; mono?: boolean }) {
  return (
    <View style={s.stat}>
      <Text size={12} weight="medium" color={color.faint} numberOfLines={1}>
        {label}
      </Text>
      <Text weight="bold" size={18} mono={mono} color={tone ?? color.ink} style={{ marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

export function SectionTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.section}>
      <Text weight="bold" size={18}>
        {title}
      </Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={12} accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }}>
          <Text size={14} weight="bold" color={color.kakiInk}>
            {action}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A transaction hash in Space Mono, shortened; tap to copy the full hash (the fork has no public explorer). */
export function TxHash({ hash, label = "Tx" }: { hash: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label} ${hash}. Copy`}
      onPress={async () => {
        await Clipboard.setStringAsync(hash).catch(() => {});
        tap();
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
      style={s.txhash}
      hitSlop={6}
    >
      <Text size={12} weight="bold" color={color.faint}>
        {label}
      </Text>
      <Text size={13} mono color={color.ai}>
        {short(hash, 8)}
      </Text>
      <Ionicons name={copied ? "checkmark" : "copy-outline"} size={14} color={copied ? color.ok : color.faint} />
    </Pressable>
  );
}

/** Shimmering placeholder bars while data loads. */
export function Skeleton({ rows = 3, height = 18, style }: { rows?: number; height?: number; style?: StyleProp<ViewStyle> }) {
  const pulse = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(pulse, { toValue: 0.5, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      );
      loop.start();
    });
    return () => loop?.stop();
  }, [pulse]);
  return (
    <View style={[{ gap: 10 }, style]} accessibilityLabel="Loading" accessibilityRole="progressbar">
      {Array.from({ length: rows }).map((_, i) => (
        <Animated.View key={i} style={{ height, width: i === rows - 1 && rows > 1 ? "62%" : "100%", borderRadius: 8, backgroundColor: color.box2, opacity: pulse }} />
      ))}
    </View>
  );
}

export function Field({ label, style, ...rest }: TextInputProps & { label?: string }) {
  return (
    <View style={{ gap: 6 }}>
      {label ? (
        <Text size={13} weight="bold" color={color.dim}>
          {label}
        </Text>
      ) : null}
      <TextInput placeholderTextColor={color.faint} {...rest} style={[s.field, style]} />
    </View>
  );
}

/** Round icon well (asset, activity kind). */
export function IconWell({ icon, tone = "ai", size = 40 }: { icon: keyof typeof Ionicons.glyphMap; tone?: "ai" | "kaki" | "ok" | "bad" | "muted"; size?: number }) {
  const c = { ai: color.ai, kaki: color.kakiInk, ok: color.ok, bad: color.bad, muted: color.dim }[tone];
  const bg = { ai: color.aiWash, kaki: color.kakiWash, ok: color.okWash, bad: color.badWash, muted: color.box2 }[tone];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Ionicons name={icon} size={size * 0.45} color={c} />
    </View>
  );
}

export const textStyle = (size: number, weight: Weight = "regular", c: string = color.ink): TextStyle => ({ fontFamily: font[weight], fontSize: size, color: c });

export const s = StyleSheet.create({
  card: { backgroundColor: color.card, borderRadius: radius.card, padding: 18, borderWidth: 1, borderColor: color.hairline },
  box: { backgroundColor: color.box, borderRadius: radius.field, padding: 14 },
  btn: { height: 54, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: 22 },
  inkGlow: { shadowColor: "#1c2a5e", shadowOpacity: 0.28, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.hairline2,
  },
  seg: { flexDirection: "row", backgroundColor: color.box2, borderRadius: radius.pill, padding: 4, borderWidth: 1, borderColor: color.hairline },
  segBtn: { flex: 1, minHeight: 44, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  segOn: { backgroundColor: color.ai, shadowColor: "#111a3d", shadowOpacity: 0.3, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  tag: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, alignSelf: "flex-start" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, minHeight: 60 },
  kv: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 9 },
  hintRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10, paddingHorizontal: 4 },
  hintDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color.kaki },
  state: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: radius.surface, padding: 14, backgroundColor: color.card },
  stateIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  stateAction: { minHeight: 44, justifyContent: "center", paddingLeft: 4 },
  stat: { flex: 1, backgroundColor: color.box, borderRadius: radius.field, padding: 14, minWidth: 0 },
  section: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 26, marginBottom: 6 },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: color.hairline2, marginTop: 8 },
  sheetTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: gutter, paddingVertical: 8 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  txhash: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 36, alignSelf: "flex-start", paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: color.box },
  field: {
    minHeight: 52,
    borderRadius: radius.field,
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.hairline2,
    paddingHorizontal: 14,
    fontFamily: font.medium,
    fontSize: 16,
    color: color.ink,
  },
});
