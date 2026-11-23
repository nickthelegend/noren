// Noren's design tokens, from packages/web/src/app/app.css (.nk): a linen canvas, paper cards, aizome indigo for
// structure and the active state, persimmon (kaki) for the one thing to do next. Urbanist for UI, Space Mono for
// amounts, addresses and tx hashes, Instrument Serif italic for the one emphasis word in a headline.
export const color = {
  canvas: "#f4efe4",
  card: "#fffdf8",
  box: "rgba(28,42,94,0.045)",
  box2: "rgba(28,42,94,0.08)",
  ink: "#17203f",
  dim: "#575c72",
  faint: "#80849a",
  hairline: "rgba(23,32,63,0.1)",
  hairline2: "rgba(23,32,63,0.2)",
  ai: "#1c2a5e",
  ai2: "#2c3d7c",
  aiWash: "rgba(28,42,94,0.08)",
  kaki: "#d9772f",
  kakiInk: "#a4520f",
  kakiWash: "rgba(217,119,47,0.12)",
  ok: "#2f7a55",
  okWash: "rgba(47,122,85,0.11)",
  bad: "#b3412c",
  badWash: "rgba(179,65,44,0.09)",
  paper: "#fbf8f1",
  scrim: "rgba(14,20,44,0.55)",
} as const;

export const font = {
  regular: "Urbanist_500Medium",
  medium: "Urbanist_600SemiBold",
  bold: "Urbanist_700Bold",
  black: "Urbanist_800ExtraBold",
  mono: "SpaceMono_400Regular",
  monoBold: "SpaceMono_700Bold",
  serif: "InstrumentSerif_400Regular_Italic",
} as const;

export const radius = { card: 24, surface: 20, field: 16, pill: 999 } as const;
export const gutter = 16;

/** Soft, warm shadow for raised paper (cards, the tab bar). */
export const shadow = {
  card: { shadowColor: "#1c2a5e", shadowOpacity: 0.07, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 2 },
  float: { shadowColor: "#17203f", shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 10 },
} as const;
