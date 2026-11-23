// 3D product art (assets/art, synced by scripts/sync-art.mjs). A file that isn't there yet renders nothing.
import React from "react";
import { Image, type ImageStyle, type StyleProp } from "react-native";
import { ART, type ArtName } from "./art.data";

export const hasArt = (name: ArtName) => ART[name] !== undefined;

export function Art({ name, size = 120, style }: { name: ArtName; size?: number; style?: StyleProp<ImageStyle> }) {
  const src = ART[name];
  if (src === undefined) return null;
  return <Image source={src} style={[{ width: size, height: size }, style]} resizeMode="contain" accessibilityIgnoresInvertColors accessible={false} />;
}
