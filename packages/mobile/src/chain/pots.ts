/**
 * Pots on Base (NorenPot + NorenPotFactory, packages/stocks/contracts/src/NorenPot.sol): friends chip USDC into one
 * contract per pot, and every spend follows the pot's own rules, readable on chain: who the members are, how many must
 * approve a spend, how much one member may spend alone, and how long a proposal stays open. Closing is a proposal
 * too; after it closes, each member takes back their share. Until `config.credit.pots` is set, every call throws
 * "Setup required: NorenPotFactory not deployed".
 */
import { erc20Abi, keccak256, parseAbi, parseEventLogs, toHex, type Address, type Chain, type Hex, type PublicClient, type WalletClient } from "viem";
// Shared by the standalone Expo app and the web app. Both supply their active Base wallet.
type Onchain = {
  pub: PublicClient;
  wallet: WalletClient;
  chain: Chain;
  address: Address;
  credit: Record<string, unknown> | null;
};
const USDC: Address = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

const factoryAbi = parseAbi([
  "function createPot(string name, address[] members, uint8 approvalsNeeded, uint128 smallSpendLimit, uint64 proposalTtl) returns (address)",
  "function potsOf(address member) view returns (address[])",
  "event PotCreated(address indexed pot, address indexed creator, string name, uint256 members, uint8 approvalsNeeded, uint128 smallSpendLimit, uint64 proposalTtl)",
]);
const potAbi = parseAbi([
  "function name() view returns (string)",
  "function rules() view returns ((uint8 approvalsNeeded, uint128 smallSpendLimit, uint64 proposalTtl))",
  "function members() view returns (address[])",
  "function contributed(address) view returns (uint256)",
  "function totalContributed() view returns (uint256)",
  "function totalSpent() view returns (uint256)",
  "function balance() view returns (uint256)",
  "function closed() view returns (bool)",
  "function balanceAtClose() view returns (uint256)",
  "function claimed(address) view returns (bool)",
  "function proposalCount() view returns (uint256)",
  "function proposal(uint256 id) view returns ((address proposer, address to, uint128 amount, uint64 createdAt, uint8 approvals, bool executed, bytes32 memo))",
  "function approvedBy(uint256 id, address member) view returns (bool)",
  "function chipIn(uint256 amount)",
  "function spend(address to, uint128 amount, bytes32 memo) returns (uint256)",
  "function approve(uint256 id)",
  "function execute(uint256 id)",
  "function proposeClose() returns (uint256)",
  "function claim() returns (uint256)",
]);

export type PotRules = { approvalsNeeded: number; smallSpendLimit: bigint; proposalTtl: number };
export type PotProposal = { id: bigint; proposer: Address; to: Address; amount: bigint; createdAt: number; approvals: number; executed: boolean; memo: string; mine: boolean; close: boolean };
export type Pot = {
  address: Address; name: string; rules: PotRules; members: Address[]; balance: bigint; totalContributed: bigint; totalSpent: bigint;
  mine: bigint; closed: boolean; balanceAtClose: bigint; claimed: boolean; proposals: PotProposal[];
};
const ZERO = "0x0000000000000000000000000000000000000000";

export const potsDeployed = (oc: Onchain | null) => !!(oc?.credit as { pots?: Address | null } | null)?.pots;
function factory(oc: Onchain): Address {
  const a = (oc.credit as { pots?: Address | null } | null)?.pots;
  if (!a) throw new Error("Setup required: NorenPotFactory not deployed (config.credit.pots is missing from the Noren server's /config)");
  return a;
}
async function write(oc: Onchain, address: Address, abi: readonly unknown[], functionName: string, args: readonly unknown[]) {
  const req = { account: oc.wallet.account!, address, abi, functionName, args } as any;
  await oc.pub.simulateContract(req);
  const hash = await oc.wallet.writeContract({ ...req, chain: oc.chain });
  const r = await oc.pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
  return { hash, logs: r.logs };
}
const read = <T,>(oc: Onchain, address: Address, functionName: string, args: readonly unknown[] = []) =>
  oc.pub.readContract({ address, abi: potAbi, functionName, args } as any) as Promise<T>;

/** A short reason fits in the proposal's 32-byte memo as text; a longer one is stored as its hash. */
export function memoOf(text: string): Hex {
  const t = text.trim();
  const bytes = new TextEncoder().encode(t);
  if (bytes.length <= 32) return toHex(bytes, { size: 32 });
  return keccak256(toHex(t));
}
/** A proposal memo as text: the reason itself when it was short, else "#" and the start of its hash. */
export function memoText(m: Hex): string {
  const raw = m.replace(/(00)+$/, "");
  try {
    const t = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from((raw.slice(2).match(/../g) ?? []).map((h) => parseInt(h, 16))));
    if (/^[\x20-\x7e -￿]+$/.test(t)) return t;
  } catch { /* a hash */ }
  return `#${m.slice(2, 10)}`;
}

export async function createPot(oc: Onchain, a: { name: string; members: Address[]; approvalsNeeded: number; smallSpendLimit: bigint; proposalTtl: number }): Promise<{ pot: Address; hash: Hex }> {
  const factoryAddress = factory(oc);
  const { hash, logs } = await write(oc, factoryAddress, factoryAbi, "createPot", [a.name, a.members, a.approvalsNeeded, a.smallSpendLimit, BigInt(a.proposalTtl)]);
  const [created] = parseEventLogs({
    abi: factoryAbi, eventName: "PotCreated",
    logs: logs.filter((log) => log.address.toLowerCase() === factoryAddress.toLowerCase()),
  });
  if (!created) throw new Error(`PotCreated missing from confirmed transaction ${hash}`);
  return { pot: created.args.pot, hash };
}
export const myPots = async (oc: Onchain): Promise<Address[]> =>
  [...((await oc.pub.readContract({ address: factory(oc), abi: factoryAbi, functionName: "potsOf", args: [oc.address] })) as Address[])].reverse();

export const potName = (oc: Onchain, address: Address) => read<string>(oc, address, "name");

export async function readPot(oc: Onchain, address: Address): Promise<Pot> {
  const [name, rules, members, balance, totalContributed, totalSpent, mine, closed, balanceAtClose, claimed, count] = await Promise.all([
    read<string>(oc, address, "name"), read<any>(oc, address, "rules"), read<Address[]>(oc, address, "members"), read<bigint>(oc, address, "balance"),
    read<bigint>(oc, address, "totalContributed"), read<bigint>(oc, address, "totalSpent"), read<bigint>(oc, address, "contributed", [oc.address]),
    read<boolean>(oc, address, "closed"), read<bigint>(oc, address, "balanceAtClose"), read<boolean>(oc, address, "claimed", [oc.address]), read<bigint>(oc, address, "proposalCount"),
  ]);
  const ids = Array.from({ length: Number(count > 30n ? 30n : count) }, (_, i) => count - 1n - BigInt(i));
  const proposals = await Promise.all(ids.map(async (id) => {
    const [p, mineA] = await Promise.all([read<any>(oc, address, "proposal", [id]), read<boolean>(oc, address, "approvedBy", [id, oc.address])]);
    return { id, proposer: p.proposer, to: p.to, amount: p.amount, createdAt: Number(p.createdAt), approvals: Number(p.approvals), executed: p.executed, memo: memoText(p.memo), mine: mineA, close: p.to === ZERO } as PotProposal;
  }));
  return { address, name, rules: { approvalsNeeded: Number(rules.approvalsNeeded), smallSpendLimit: rules.smallSpendLimit, proposalTtl: Number(rules.proposalTtl) }, members, balance, totalContributed, totalSpent, mine, closed, balanceAtClose, claimed, proposals };
}

export async function chipIntoPot(oc: Onchain, pot: Address, amount: bigint): Promise<Hex> {
  const allowance = await oc.pub.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [oc.address, pot] });
  if (allowance < amount) await write(oc, USDC, erc20Abi, "approve", [pot, amount]);
  return (await write(oc, pot, potAbi, "chipIn", [amount])).hash;
}
export const spendFromPot = async (oc: Onchain, pot: Address, to: Address, amount: bigint, reason: string) => (await write(oc, pot, potAbi, "spend", [to, amount, memoOf(reason)])).hash;
export const approveSpend = async (oc: Onchain, pot: Address, id: bigint) => (await write(oc, pot, potAbi, "approve", [id])).hash;
export const executeSpend = async (oc: Onchain, pot: Address, id: bigint) => (await write(oc, pot, potAbi, "execute", [id])).hash;
export const proposeClose = async (oc: Onchain, pot: Address) => (await write(oc, pot, potAbi, "proposeClose", [])).hash;
export const claimShare = async (oc: Onchain, pot: Address) => (await write(oc, pot, potAbi, "claim", [])).hash;

/** What a member gets back after the pot closes: balance at close × their share of everything chipped in. */
export const shareOf = (p: Pot) => (p.totalContributed === 0n ? 0n : (p.balanceAtClose * p.mine) / p.totalContributed);
export const isLive = (p: Pot, x: PotProposal, now: number) => !p.closed && !x.executed && now <= x.createdAt + p.rules.proposalTtl;
