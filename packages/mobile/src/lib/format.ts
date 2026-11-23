// Pure formatting helpers (no React, no network): amounts in base units, shortened hex, countdowns.

/** USDC base units (6 dp) → "1,234.50". */
export const usdc = (base: string | bigint | undefined | null) =>
  base === undefined || base === null ? "–" : (Number(BigInt(base)) / 1e6).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Small USDC amounts (interest earned so far) keep their digits: 0.000123 → "0.000123", not "0.00". */
export const usdcFine = (base: bigint) => {
  const n = Number(base) / 1e6;
  return n > 0 && n < 0.01 ? n.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 6 }) : usdc(base);
};

/** An 8-decimal USD value (Chainlink) → "183.21". */
export const usd8 = (v: bigint, dp = 2) => (Number(v) / 1e8).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

/** A token amount with `decimals` → "0.1234" (trailing zeros dropped). */
export const units = (v: bigint, decimals: number, dp = 4) => (Number(v) / 10 ** decimals).toLocaleString("en-US", { maximumFractionDigits: dp });

/** 0x1234…abcd */
export const short = (h?: string | null, n = 6) => (h ? (h.length <= n + 6 ? h : `${h.slice(0, n)}…${h.slice(-4)}`) : "");

/** Parses a decimal string into base units; null when it isn't a valid non-negative number with at most `decimals` places. */
export function parseAmount(text: string, decimals: number): bigint | null {
  const t = text.trim();
  if (!/^\d*(\.\d*)?$/.test(t) || t === "" || t === ".") return null;
  const [whole, frac = ""] = t.split(".");
  if (frac.length > decimals) return null;
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** Keypad entry for a dollar amount: digits, one dot, at most 2 decimals, at most 7 whole digits. */
export function keypadPress(text: string, key: string): string {
  if (key === "del") return text.slice(0, -1);
  if (key === ".") return text.includes(".") ? text : (text || "0") + ".";
  if (!/^\d$/.test(key)) return text;
  if (text.includes(".") && text.split(".")[1].length >= 2) return text;
  if (!text.includes(".") && text.replace(/^0+/, "").length >= 7) return text;
  return text === "0" ? key : text + key;
}

/** "2 d 4 h", "3 h 12 min", "45 min", "under a minute", or "passed" for a deadline `at` (unix s) seen at `now`. */
export function countdown(at: number, now: number): string {
  const s = at - now;
  if (s <= 0) return "passed";
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min`;
  return "under a minute";
}

/** "Nov 23, 14:05" in the device's locale. */
export const when = (t: number) =>
  new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

export const day = (t: number) => new Date(t * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** "just now", "5 min ago", "3 h ago", else the date. */
export function ago(t: number, now = Math.floor(Date.now() / 1000)) {
  const s = Math.max(0, now - t);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : day(t);
}

/** Basis points → "10%" / "12.5%". */
export const bps = (b: number) => `${Number((b / 100).toFixed(2))}%`;

/** Seconds → "7 days", "48 hours", "30 minutes". */
export function duration(sec: number) {
  if (sec % 86400 === 0) return `${sec / 86400} day${sec === 86400 ? "" : "s"}`;
  if (sec % 3600 === 0) return `${sec / 3600} hour${sec === 3600 ? "" : "s"}`;
  return `${Math.round(sec / 60)} minutes`;
}
