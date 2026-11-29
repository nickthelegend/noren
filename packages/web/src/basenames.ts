/**
 * Basenames on Base: name.base.eth ⇄ address, read on chain through the Basenames Registry
 * (0xb94704422c2a1e396835a571837aa5ae53285a95, github.com/base/basenames). Forward: Registry.resolver(namehash(name))
 * then addr(node). Reverse: the node of "<address>.80002105.reverse" (ENSIP-19, Base's coin type 0x80002105), then
 * name(node), accepted only when that name resolves back to the same address. No key and no API: works on Base and on
 * a fork of it.
 */
import { getAddress, isAddress, parseAbi, type Address, type PublicClient } from "viem";
import { namehash, normalize } from "viem/ens";

export const BASENAMES_REGISTRY = "0xb94704422c2a1e396835a571837aa5ae53285a95" as Address;
const ZERO = "0x0000000000000000000000000000000000000000";
const registryAbi = parseAbi(["function resolver(bytes32 node) view returns (address)"]);
const resolverAbi = parseAbi(["function addr(bytes32 node) view returns (address)", "function name(bytes32 node) view returns (string)"]);

export const isBasename = (s: string) => /^[^\s.]+(\.[^\s.]+)*\.base\.eth$/i.test(s.trim());

async function resolverOf(pub: PublicClient, node: `0x${string}`): Promise<Address | null> {
  const r = (await pub.readContract({ address: BASENAMES_REGISTRY, abi: registryAbi, functionName: "resolver", args: [node] })) as Address;
  return r === ZERO ? null : r;
}

/** name.base.eth → its address, or null when the name has no address on Base. */
export async function resolveBasename(pub: PublicClient, name: string): Promise<Address | null> {
  if (!isBasename(name)) return null;
  const node = namehash(normalize(name.trim()));
  const r = await resolverOf(pub, node);
  if (!r) return null;
  const a = (await pub.readContract({ address: r, abi: resolverAbi, functionName: "addr", args: [node] })) as Address;
  return a === ZERO ? null : getAddress(a);
}

/** An address → its primary basename (verified both ways), or null. */
export async function basenameOf(pub: PublicClient, address: Address): Promise<string | null> {
  if (!isAddress(address)) return null;
  const node = namehash(`${address.slice(2).toLowerCase()}.80002105.reverse`);
  const r = await resolverOf(pub, node);
  if (!r) return null;
  const name = (await pub.readContract({ address: r, abi: resolverAbi, functionName: "name", args: [node] })) as string;
  if (!name) return null;
  return (await resolveBasename(pub, name))?.toLowerCase() === address.toLowerCase() ? name : null;
}

/** Turns what someone typed (0x… or name.base.eth) into an address, or explains why not. */
export async function toAddress(pub: PublicClient, input: string): Promise<{ address: Address; name: string | null } | { error: string }> {
  const s = input.trim();
  if (isAddress(s)) return { address: getAddress(s), name: null };
  if (!isBasename(s)) return { error: `${s.slice(0, 24)}: not a Base address or a name.base.eth` };
  const a = await resolveBasename(pub, s).catch(() => null);
  return a ? { address: a, name: s.toLowerCase() } : { error: `${s} has no address on Base` };
}
