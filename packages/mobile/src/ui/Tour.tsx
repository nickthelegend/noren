// First-run spotlight tour: a step-through overlay that lights up real elements on the screen with a short caption,
// instead of help paragraphs on the screens themselves. Skippable; each tour shows once per device (AsyncStorage).
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, useWindowDimensions, View, type ViewProps } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Button, Text, tap } from "./kit";
import { color, radius, shadow } from "./theme";

export type TourStep = { id: string; title: string; body: string };
type Rect = { x: number; y: number; w: number; h: number };
type Ctx = { register: (id: string, v: View | null) => void; start: (key: string, steps: TourStep[], force?: boolean) => void };
const TourCtx = createContext<Ctx>({ register: () => {}, start: () => {} });
const seenKey = (k: string) => `noren.tour.${k}.v1`;

export function TourProvider({ children }: { children: React.ReactNode }) {
  const views = useRef(new Map<string, View>());
  const [run, setRun] = useState<{ key: string; steps: TourStep[]; i: number; rect: Rect | null } | null>(null);

  const register = useCallback((id: string, v: View | null) => {
    if (v) views.current.set(id, v);
    else views.current.delete(id);
  }, []);

  const measure = (id: string) =>
    new Promise<Rect | null>((ok) => {
      const v = views.current.get(id);
      if (!v) return ok(null);
      v.measureInWindow((x, y, w, h) => ok(w > 0 && h > 0 ? { x, y, w, h } : null));
    });

  const show = useCallback(async (key: string, steps: TourStep[], i: number) => {
    // Skip steps whose element isn't on screen.
    for (let j = i; j < steps.length; j++) {
      const rect = await measure(steps[j].id);
      if (rect) return setRun({ key, steps, i: j, rect });
    }
    setRun(null);
    AsyncStorage.setItem(seenKey(key), "1").catch(() => {});
  }, []);

  const start = useCallback(
    (key: string, steps: TourStep[], force?: boolean) => {
      AsyncStorage.getItem(seenKey(key))
        .then((v) => {
          if (v && !force) return;
          // Wait for layout (fonts, data) to settle before measuring.
          setTimeout(() => show(key, steps, 0), 700);
        })
        .catch(() => {});
    },
    [show],
  );

  const end = () => {
    if (run) AsyncStorage.setItem(seenKey(run.key), "1").catch(() => {});
    setRun(null);
  };

  return (
    <TourCtx.Provider value={{ register, start }}>
      {children}
      {run && run.rect ? <Overlay step={run.steps[run.i]} rect={run.rect} n={run.i + 1} of={run.steps.length} onNext={() => { tap(); show(run.key, run.steps, run.i + 1); }} onSkip={end} /> : null}
    </TourCtx.Provider>
  );
}

function Overlay({ step, rect, n, of, onNext, onSkip }: { step: TourStep; rect: Rect; n: number; of: number; onNext: () => void; onSkip: () => void }) {
  const { width, height } = useWindowDimensions();
  const pad = 8;
  const r = { x: Math.max(4, rect.x - pad), y: Math.max(4, rect.y - pad), w: Math.min(width - 8, rect.w + pad * 2), h: rect.h + pad * 2 };
  const below = r.y + r.h + 220 < height;
  const last = n === of;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onSkip} statusBarTranslucent>
      <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
        <View style={[s.scrim, { left: 0, top: 0, right: 0, height: r.y }]} />
        <View style={[s.scrim, { left: 0, top: r.y + r.h, right: 0, bottom: 0 }]} />
        <View style={[s.scrim, { left: 0, top: r.y, width: r.x, height: r.h }]} />
        <View style={[s.scrim, { left: r.x + r.w, top: r.y, right: 0, height: r.h }]} />
        <View pointerEvents="none" style={[s.ring, { left: r.x, top: r.y, width: r.w, height: r.h }]} />
        <View style={[s.card, shadow.float, below ? { top: r.y + r.h + 12 } : { bottom: height - r.y + 12 }]}>
          <Text size={12} weight="bold" color={color.kakiInk}>
            {n} of {of}
          </Text>
          <Text weight="bold" size={18} style={{ marginTop: 4 }}>
            {step.title}
          </Text>
          <Text size={15} color={color.dim} style={{ marginTop: 4, lineHeight: 21 }}>
            {step.body}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 14 }}>
            <Pressable onPress={onSkip} hitSlop={10} accessibilityRole="button" style={{ minHeight: 44, justifyContent: "center" }}>
              <Text weight="bold" size={14} color={color.dim}>
                Skip tour
              </Text>
            </Pressable>
            <Button title={last ? "Done" : "Next"} small onPress={onNext} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Wrap an element the tour can light up. */
export function Spot({ id, children, ...rest }: ViewProps & { id: string; children: React.ReactNode }) {
  const { register } = useContext(TourCtx);
  return (
    <View {...rest} collapsable={false} ref={(v) => register(id, v)}>
      {children}
    </View>
  );
}

/** Starts a screen's tour once its data is on screen (`when`). */
export function useTour(key: string, steps: TourStep[], when = true) {
  const { start } = useContext(TourCtx);
  const done = useRef(false);
  useEffect(() => {
    if (!when || done.current) return;
    done.current = true;
    start(key, steps);
  }, [when]); // eslint-disable-line react-hooks/exhaustive-deps
  return { replay: () => start(key, steps, true) };
}

const s = StyleSheet.create({
  scrim: { position: "absolute", backgroundColor: color.scrim },
  ring: { position: "absolute", borderRadius: radius.surface, borderWidth: 2, borderColor: color.kaki },
  card: { position: "absolute", left: 16, right: 16, backgroundColor: color.card, borderRadius: radius.card, padding: 18 },
});
