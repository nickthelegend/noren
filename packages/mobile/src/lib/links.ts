// Pure link parsing and building: Noren payment links, send-by-link claims, gift claims.

const ID = /0x[0-9a-fA-F]{64}/;

/** The invoice ID in a Noren payment link (".../#/pay/0x…", "noren://pay/0x…", or a bare 0x… id), else null. */
export function invoiceIdFrom(text: string): `0x${string}` | null {
  const t = text.trim();
  const m = /(?:#\/pay\/|noren:\/\/pay\/|^)(0x[0-9a-fA-F]{64})(?:[?/#].*)?$/.exec(t);
  return m ? (m[1].toLowerCase() as `0x${string}`) : null;
}

/** The web checkout origin a pasted link came from ("http://host:5190/" for ".../#/pay/…"), else null. */
export function webOriginFrom(text: string): string | null {
  const m = /^(https?:\/\/[^#]+?)\/?#\/pay\//.exec(text.trim());
  return m ? m[1].replace(/\/+$/, "") : null;
}

export const checkoutUrl = (web: string, invoiceId: string) => `${web.replace(/\/+$/, "")}/#/pay/${invoiceId}`;

/** A send-by-link URL: the one-time key travels in the link itself. */
export const claimLink = (key: `0x${string}`) => `noren://claim?k=${key}`;

/** The one-time key in a claim link (noren://claim?k=0x…, or the bare key), else null. */
export function claimKeyFrom(text: string): `0x${string}` | null {
  const t = text.trim();
  const m = /(?:[?&]k=|^)(0x[0-9a-fA-F]{64})(?:&.*)?$/.exec(t);
  return m ? (m[1].toLowerCase() as `0x${string}`) : null;
}

/**
 * Gift and circle links carry a one-time key (whoever has the link can use it, like send-by-link):
 * noren://gift/<id>?k=<link key> claims a time-lock gift (the key signs NorenGifts.claimDigest for the claimer);
 * noren://circle/<id>?k=<invite key> joins a Secret Santa circle (the key signs NorenGifts.joinDigest).
 */
export const giftLink = (id: string | bigint, key: string) => `noren://gift/${id}?k=${key}`;
export const circleLink = (id: string | bigint, key: string) => `noren://circle/${id}?k=${key}`;
export function giftIdFrom(text: string, kind: "gift" | "circle" = "gift"): string | null {
  const m = new RegExp(`^noren://${kind}/([0-9]+)(?:\\?k=0x[0-9a-fA-F]{64})?$`).exec(text.trim());
  return m ? m[1] : null;
}
/** A group stocking has no key: anyone may chip in. noren://stocking/<id> */
export const stockingLink = (id: string | bigint) => `noren://stocking/${id}`;
export function stockingIdFrom(text: string): string | null {
  const m = /^noren:\/\/stocking\/([0-9]+)$/.exec(text.trim());
  return m ? m[1] : null;
}
/** The one-time key in a gift or circle link, else null. */
export function linkKeyFrom(text: string): `0x${string}` | null {
  const m = /^noren:\/\/(?:gift|circle)\/[0-9]+\?k=(0x[0-9a-fA-F]{64})$/.exec(text.trim());
  return m ? (m[1].toLowerCase() as `0x${string}`) : null;
}

/** Is `text` a Noren link of any kind we can open? */
export function linkKind(text: string): "pay" | "claim" | "gift" | "circle" | "stocking" | null {
  if (invoiceIdFrom(text)) return "pay";
  if (/^noren:\/\/claim\?/.test(text.trim()) && claimKeyFrom(text)) return "claim";
  if (giftIdFrom(text, "gift")) return "gift";
  if (giftIdFrom(text, "circle")) return "circle";
  if (stockingIdFrom(text)) return "stocking";
  return null;
}

export { ID as HEX32 };
