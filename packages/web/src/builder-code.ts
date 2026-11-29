/**
 * Base Builder Codes (ERC-8021): every transaction the app sends carries Noren's builder code as a calldata suffix, so
 * Base attributes the activity to Noren. Layout (read from the end): the 16-byte marker 0x8021…8021, a 1-byte schema
 * id (0 = a plain list of codes), a 1-byte length, then the codes as ASCII, comma-separated
 * (docs.base.org/base-chain/quickstart/builder-codes). The code comes from Base Dashboard (Settings → Builder Code):
 * set VITE_NOREN_BUILDER_CODE; without it no suffix is added and the app says "Setup required".
 */
import { toHex, type Hex } from "viem";

export const ERC8021_MARKER = "80218021802180218021802180218021";

export function builderCodeSuffix(codes: string[]): Hex {
  if (!codes.length || codes.some((c) => !/^[\x21-\x7e]+$/.test(c) || c.includes(","))) throw new Error("Builder codes are printable ASCII without commas");
  const body = new TextEncoder().encode(codes.join(","));
  if (body.length > 255) throw new Error("Builder codes are at most 255 bytes together");
  return `${toHex(body)}${body.length.toString(16).padStart(2, "0")}00${ERC8021_MARKER}` as Hex;
}

/** The builder codes at the end of some calldata, or null when it carries no ERC-8021 schema-0 suffix. */
export function builderCodesOf(data: Hex): string[] | null {
  const h = data.slice(2).toLowerCase();
  if (h.length < 36 || !h.endsWith(ERC8021_MARKER)) return null;
  const schema = h.slice(-34, -32), len = parseInt(h.slice(-36, -34), 16);
  if (schema !== "00" || h.length < 36 + len * 2) return null;
  const body = h.slice(-36 - len * 2, -36);
  return new TextDecoder().decode(Uint8Array.from(body.match(/../g)!.map((b) => parseInt(b, 16)))).split(",");
}

const raw = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_NOREN_BUILDER_CODE;
const code = raw?.trim() || null;
/** Noren's registered builder code, or null (Setup required: register on Base Dashboard and set VITE_NOREN_BUILDER_CODE). */
export const BUILDER_CODE = code;
/** Pass as `dataSuffix` to every wallet client: undefined when no code is set. */
export const BUILDER_SUFFIX: Hex | undefined = code ? builderCodeSuffix([code]) : undefined;
