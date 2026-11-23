/**
 * Gifts on Base (NorenGifts, packages/stocks/contracts/src/NorenGifts.sol): time-lock gifts and Secret Santa circles.
 * Every contract call the Gifts screens make is in this module. The ABI is synced from the stocks SDK
 * (scripts/sync-abi.mjs). Until `config.credit.gifts` is set, every call throws "Setup required: NorenGifts not deployed".
 *
 * Link keys: a gift link and a circle invite carry a fresh one-time key. Its address is the gift's `claimSigner` or
 * the circle's `inviteSigner`; the holder signs NorenGifts.claimDigest / joinDigest for their own address, so the
 * key alone can't redirect funds to someone else. Secrets the organiser or a Santa must keep (the circle seed, the
 * invite key, a pick's salt, a gift's link key) live in this device's secure storage, never on-chain or in logs.
 */
import { encodeAbiParameters, erc20Abi, keccak256, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import * as SecureStore from "expo-secure-store";
import { norenGiftsAbi } from "./abi";
import { USDC, type Onchain } from "./onchain";

export const CIRCLE_STATES = ["None", "Open", "Drawn", "Unwrapped"] as const;
export type CircleState = (typeof CIRCLE_STATES)[number];
export type Circle = {
  id: bigint;
  organiser: Address;
  inviteSigner: Address;
  budget: bigint;
  joinUntil: number;
  revealAt: number;
  organiserPays: boolean;
  state: CircleState;
  members: Address[];
};
export type Member = { joined: boolean; wantsUsdc: boolean; pickHash: Hex; pick: Address; picked: boolean };
export type Gift = {
  id: bigint;
  giver: Address;
  token: Address;
  recipient: Address;
  claimSigner: Address;
  amount: bigint;
  unlockAt: number;
  claimBy: number;
  opened: boolean;
  refunded: boolean;
  /** NorenGifts.giftValue: USDC principal plus live Aave interest, or raw stock units (0 once opened or refunded). */
  value: bigint;
};
const ZERO = "0x0000000000000000000000000000000000000000";

export const giftsDeployed = (oc: Onchain | null) => !!oc?.credit?.gifts;
function giftsAddress(oc: Onchain): Address {
  const a = oc.credit?.gifts as Address | null | undefined;
  if (!a) throw new Error("Setup required: NorenGifts not deployed (config.credit.gifts is missing from the Noren server's /config)");
  return a;
}

async function send(oc: Onchain, functionName: string, args: readonly unknown[]): Promise<Hex> {
  const address = giftsAddress(oc);
  const req = { account: oc.wallet.account!, address, abi: norenGiftsAbi, functionName, args } as any;
  await oc.pub.simulateContract(req);
  const hash = await oc.wallet.writeContract({ ...req, chain: oc.chain });
  const r = await oc.pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`NorenGifts.${functionName} reverted: ${hash}`);
  return hash;
}
async function read<T>(oc: Onchain, functionName: string, args: readonly unknown[] = []): Promise<T> {
  return (await oc.pub.readContract({ address: giftsAddress(oc), abi: norenGiftsAbi, functionName, args } as any)) as T;
}
async function approve(oc: Onchain, token: Address, amount: bigint) {
  const spender = giftsAddress(oc);
  const allowance = await oc.pub.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [oc.address, spender] });
  if (allowance >= amount) return;
  const h = await oc.wallet.writeContract({ address: token, abi: erc20Abi, functionName: "approve", args: [spender, amount], chain: oc.chain, account: oc.wallet.account! });
  if ((await oc.pub.waitForTransactionReceipt({ hash: h })).status !== "success") throw new Error(`approve reverted: ${h}`);
}
/** The new id from a receipt's event (Gifted / CircleCreated), read back from the chain. */
async function idFrom(oc: Onchain, hash: Hex, eventName: "Gifted" | "CircleCreated"): Promise<bigint> {
  const r = await oc.pub.getTransactionReceipt({ hash });
  const logs = await oc.pub.getContractEvents({ address: giftsAddress(oc), abi: norenGiftsAbi, eventName, fromBlock: r.blockNumber, toBlock: r.blockNumber } as any);
  const ev = (logs as any[]).find((l) => l.transactionHash === hash);
  if (!ev) throw new Error(`no ${eventName} event in ${hash}`);
  return ev.args.id as bigint;
}

// ---------------------------------------------------------------- device secrets

const SECRETS = "noren.gifts.secrets.v1";
type Secrets = { gifts: Record<string, Hex>; circles: Record<string, { seed?: Hex; invite?: Hex; pick?: { token: Address; salt: Hex } }> };
async function secrets(): Promise<Secrets> {
  try {
    return { gifts: {}, circles: {}, ...JSON.parse((await SecureStore.getItemAsync(SECRETS)) ?? "{}") };
  } catch {
    return { gifts: {}, circles: {} };
  }
}
async function saveSecrets(s: Secrets) {
  await SecureStore.setItemAsync(SECRETS, JSON.stringify(s), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
}
export const giftKey = async (id: bigint) => (await secrets()).gifts[String(id)] ?? null;
export const circleSecrets = async (id: bigint) => (await secrets()).circles[String(id)] ?? {};
const randomHex = () => generatePrivateKey(); // 32 random bytes from the device RNG

// ---------------------------------------------------------------- time-lock gifts

/**
 * Locks `amount` of `token` (a Coinbase stock, or USDC that earns Aave interest while it waits) until `unlockAt`.
 * Unclaimed by `claimBy`, the giver can take it back. Returns the gift id and its link key (for the claim link).
 */
export async function giftTimeLock(oc: Onchain, a: { token: Address; amount: bigint; unlockAt: number; claimBy: number }): Promise<{ id: bigint; key: Hex; hash: Hex }> {
  const key = randomHex();
  const signer = privateKeyToAccount(key).address;
  await approve(oc, a.token, a.amount);
  const hash = await send(oc, "giftTimeLock", [a.token, a.amount, BigInt(a.unlockAt), BigInt(a.claimBy), ZERO, signer]);
  const id = await idFrom(oc, hash, "Gifted");
  const s = await secrets();
  s.gifts[String(id)] = key;
  await saveSecrets(s);
  return { id, key, hash };
}

/** Claims a link gift for this wallet: the link key signs NorenGifts.claimDigest(id, me). */
export async function claimGift(oc: Onchain, id: bigint, linkKey: Hex): Promise<Hex> {
  const digest = await read<Hex>(oc, "claimDigest", [id, oc.address]);
  const signature = await privateKeyToAccount(linkKey).sign({ hash: digest });
  return send(oc, "claim", [id, oc.address, signature]);
}

/**
 * After the unlock date the recipient opens the gift: the stock itself, or USDC for it (`asUsdc`: always for US
 * claimants; the stock is sold to a 1inch Aqua maker at the Chainlink price, at least `minUsdcOut`).
 */
export const openGift = (oc: Onchain, id: bigint, asUsdc: boolean, minUsdcOut: bigint) => send(oc, "open", [id, asUsdc, minUsdcOut]);

/** The giver takes back a gift nobody claimed by its claim-by date (USDC with its interest). */
export const refundUnclaimed = (oc: Onchain, id: bigint) => send(oc, "refundUnclaimed", [id]);

export async function readGift(oc: Onchain, id: bigint): Promise<Gift> {
  const [g, value] = await Promise.all([read<any>(oc, "gift", [id]), read<bigint>(oc, "giftValue", [id])]);
  return {
    id,
    giver: g.giver,
    token: g.token,
    recipient: g.recipient,
    claimSigner: g.claimSigner,
    amount: g.amount,
    unlockAt: Number(g.unlockAt),
    claimBy: Number(g.claimBy),
    opened: g.opened,
    refunded: g.refunded,
    value,
  };
}
export const giftStatus = (g: Gift, now: number) =>
  g.refunded ? "Returned" : g.opened ? "Opened" : g.recipient === ZERO ? (now > g.claimBy ? "Unclaimed" : "Waiting for claim") : now < g.unlockAt ? "Claimed · locked" : "Ready to open";

/** Gifts this wallet gave, and gifts claimed by or sent to it (events since the stack's deploy block), newest first. */
export async function myGifts(oc: Onchain): Promise<{ given: Gift[]; received: Gift[] }> {
  const address = giftsAddress(oc);
  const q = (eventName: string, args: Record<string, Address>) => oc.pub.getContractEvents({ address, abi: norenGiftsAbi, eventName, args, fromBlock: oc.stocksFrom } as any) as Promise<any[]>;
  const [gave, claimed, direct] = await Promise.all([q("Gifted", { giver: oc.address }), q("Claimed", { recipient: oc.address }), q("Gifted", {})]);
  const ids = (logs: any[]) => [...new Set(logs.map((l) => String(l.args.id)))].map(BigInt).reverse();
  const toMe = direct.filter((l) => String(l.args.recipient).toLowerCase() === oc.address.toLowerCase());
  const [given, received] = await Promise.all([Promise.all(ids(gave).map((id) => readGift(oc, id))), Promise.all(ids([...claimed, ...toMe]).map((id) => readGift(oc, id)))]);
  return { given, received };
}

// ---------------------------------------------------------------- Secret Santa circles

/**
 * Organiser: creates a circle. The seed (committed as keccak256(abi.encode(seed))) and the invite key are kept on
 * this device; the share link carries the invite key. In "organiser pays" mode only the organiser needs USDC.
 */
export async function createCircle(oc: Onchain, a: { budget: bigint; joinUntil: number; revealAt: number; organiserPays: boolean }): Promise<{ id: bigint; invite: Hex; hash: Hex }> {
  const seed = randomHex();
  const invite = randomHex();
  const seedHash = keccak256(encodeAbiParameters([{ type: "bytes32" }], [seed]));
  // Keep the secrets before the transaction, so a crash can't lose the seed of a created circle.
  const s = await secrets();
  s.circles["pending"] = { seed, invite };
  await saveSecrets(s);
  const hash = await send(oc, "createCircle", [a.budget, BigInt(a.joinUntil), BigInt(a.revealAt), a.organiserPays, privateKeyToAccount(invite).address, seedHash]);
  const id = await idFrom(oc, hash, "CircleCreated");
  const s2 = await secrets();
  s2.circles[String(id)] = { seed, invite };
  delete s2.circles["pending"];
  await saveSecrets(s2);
  return { id, invite, hash };
}

/** Joins with the invite link key's signature over this wallet; pays the budget unless the organiser pays. */
export async function joinCircle(oc: Onchain, c: Circle, inviteKey: Hex): Promise<Hex> {
  const digest = await read<Hex>(oc, "joinDigest", [c.id, oc.address]);
  const invite = await privateKeyToAccount(inviteKey).sign({ hash: digest });
  if (!c.organiserPays) await approve(oc, USDC, c.budget);
  return send(oc, "joinCircle", [c.id, invite]);
}

/** Organiser, after joining closes: reveals the committed seed and fixes the draw (organiser pays: funds every budget). */
export async function drawCircle(oc: Onchain, c: Circle): Promise<Hex> {
  const { seed } = await circleSecrets(c.id);
  if (!seed) throw new Error("This phone doesn't hold the circle's seed: only the organiser's device can draw.");
  if (c.organiserPays) await approve(oc, USDC, c.budget * BigInt(c.members.length));
  return send(oc, "draw", [c.id, seed]);
}

/** Who this wallet gives to (after the draw). */
export const gifteeOf = (oc: Onchain, id: bigint, santa: Address) => read<Address>(oc, "gifteeOf", [id, santa]);

/** Santa: seals a pick (USDC or a stock) as keccak256(abi.encode(token, salt, santa, id)); the salt stays on this phone. */
export const pickHashOf = (token: Address, salt: Hex, santa: Address, id: bigint) =>
  keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }, { type: "address" }, { type: "uint256" }], [token, salt, santa, id]));
export async function commitPick(oc: Onchain, id: bigint, token: Address): Promise<Hex> {
  const salt = randomHex();
  const s = await secrets();
  s.circles[String(id)] = { ...s.circles[String(id)], pick: { token, salt } };
  await saveSecrets(s);
  return send(oc, "commitPick", [id, pickHashOf(token, salt, oc.address, id)]);
}
/** Santa, on reveal day: opens the sealed pick with the salt kept on this phone. */
export async function revealPick(oc: Onchain, id: bigint): Promise<Hex> {
  const { pick } = await circleSecrets(id);
  if (!pick) throw new Error("This phone doesn't hold your sealed pick's salt.");
  return send(oc, "revealPick", [id, pick.token, pick.salt]);
}
/** Giftee: receive USDC whatever was picked (US persons always). */
export const setWantsUsdc = (oc: Onchain, id: bigint, wants: boolean) => send(oc, "setWantsUsdc", [id, wants]);
/** Anyone after the reveal time: every pick is bought and delivered in one transaction. */
export const unwrapCircle = (oc: Onchain, id: bigint) => send(oc, "unwrap", [id]);
/** Refunds a circle that never reached 3 members, or was never drawn a week after reveal. */
export const cancelCircle = (oc: Onchain, id: bigint) => send(oc, "cancelCircle", [id]);

export async function readCircle(oc: Onchain, id: bigint): Promise<Circle> {
  const [c, members] = await read<[any, readonly Address[]]>(oc, "circle", [id]);
  return {
    id,
    organiser: c.organiser,
    inviteSigner: c.inviteSigner,
    budget: c.budget,
    joinUntil: Number(c.joinUntil),
    revealAt: Number(c.revealAt),
    organiserPays: c.organiserPays,
    state: CIRCLE_STATES[Number(c.state)] ?? "None",
    members: [...members],
  };
}
export async function readMember(oc: Onchain, id: bigint, who: Address): Promise<Member> {
  const [joined, wantsUsdc, pickHash, pick, picked] = await read<[boolean, boolean, Hex, Address, boolean]>(oc, "member", [id, who]);
  return { joined, wantsUsdc, pickHash, pick, picked };
}

/** Circles this wallet organises or joined (CircleCreated / Joined since the stack's deploy block), newest first. */
export async function myCircles(oc: Onchain): Promise<Circle[]> {
  const address = giftsAddress(oc);
  const [made, joined] = await Promise.all([
    oc.pub.getContractEvents({ address, abi: norenGiftsAbi, eventName: "CircleCreated", args: { organiser: oc.address }, fromBlock: oc.stocksFrom } as any) as Promise<any[]>,
    oc.pub.getContractEvents({ address, abi: norenGiftsAbi, eventName: "Joined", args: { member: oc.address }, fromBlock: oc.stocksFrom } as any) as Promise<any[]>,
  ]);
  const ids = [...new Set([...made, ...joined].map((l) => String(l.args.id)))].map(BigInt).sort((a, b) => (a < b ? 1 : -1));
  return Promise.all(ids.map((id) => readCircle(oc, id)));
}
