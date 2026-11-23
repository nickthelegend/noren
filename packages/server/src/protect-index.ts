// NorenProtect index: every protected payment, dispute and merchant, kept in memory by the Noren server so the apps'
// Disputes screens never wait on cold chain reads (a fresh fork fetches each slot from upstream Base on first touch;
// on mainnet it saves dozens of RPC calls per screen).
//
// One getLogs sweep over all NorenProtect events (chunked), then a poll every few seconds for new logs. Only the
// payments and merchants an event touched are re-read, so the index always matches the contract's own views. Nothing
// is derived that the chain doesn't say: state, claim and bond come from NorenProtect itself; dispute and refund times
// are the blocks' timestamps.
import { createPublicClient, http, parseAbi, parseEventLogs, type Address, type Hex } from 'viem';

export const protectIndexAbi = parseAbi([
  'event TermsSet(address indexed merchant, address arbiter, uint64 window, uint16 penaltyBps, bool bondMode)',
  'event MinimumSet(address indexed merchant, address indexed token, uint256 minAmount)',
  'event BondStaked(address indexed merchant, address indexed token, uint256 amount)',
  'event BondWithdrawn(address indexed merchant, address indexed token, uint256 amount)',
  'event Paid(bytes32 indexed id, address indexed merchant, address indexed buyer, address token, uint256 amount, bool bonded, uint64 windowEnd, bytes32 ref)',
  'event UsagePublished(bytes32 indexed id, uint32 usedUnits, uint32 totalUnits, bytes32 receiptHash)',
  'event Disputed(bytes32 indexed id, uint256 claim, uint8 reason, bytes32 evidenceHash)',
  'event Contested(bytes32 indexed id, bytes32 evidenceHash)',
  'event Ruled(bytes32 indexed id, uint256 refund)',
  'event Refunded(bytes32 indexed id, address indexed buyer, uint256 refund, uint256 penalty, uint8 how)',
  'event Released(bytes32 indexed id, address indexed merchant, uint256 amount)',
  'function payment(bytes32 id) view returns ((address buyer, address merchant, address token, address arbiter, uint128 amount, uint128 claim, uint64 paidAt, uint64 windowEnd, uint64 disputedAt, uint64 contestedAt, uint32 usedUnits, uint32 totalUnits, uint16 penaltyBps, bool bonded, uint8 state, bytes32 ref))',
  'function deadline(bytes32 id) view returns (uint64)',
  'function terms(address merchant) view returns (address arbiter, uint64 window, uint16 penaltyBps, bool bondMode)',
  'function record(address merchant) view returns (uint64 payments, uint64 disputes, uint64 refundedByMerchant, uint64 lostByDefault, uint64 lostByRuling, uint64 won, uint64 arbiterTimeouts)',
  'function bond(address merchant, address token) view returns (uint256)',
  'function bondLocked(address merchant, address token) view returns (uint256)',
  'function slashed(address merchant, address token) view returns (uint256)',
]);

const STATES = ['None', 'Held', 'Disputed', 'Contested', 'Released', 'Refunded'] as const;
export type IndexedPayment = {
  id: Hex; buyer: Address; merchant: Address; token: Address; arbiter: Address; amount: bigint; claim: bigint;
  paidAt: number; windowEnd: number; disputedAt: number; contestedAt: number; usedUnits: number; totalUnits: number;
  penaltyBps: number; bonded: boolean; state: (typeof STATES)[number]; ref: Hex; deadline: number;
};
export type IndexedMerchant = {
  merchant: Address;
  terms: { arbiter: Address; windowSeconds: number; penaltyBps: number; bondMode: boolean } | null;
  record: { payments: number; disputes: number; refundedByMerchant: number; lostByDefault: number; lostByRuling: number; won: number; arbiterTimeouts: number };
  bond: { staked: bigint; locked: bigint; free: bigint; slashed: bigint };
};
export type ProtectSummary = { open: number; refunded: number; refundedUsdc: bigint; pairs: { disputedAt: number; refundedAt: number | null }[] };

export type ProtectIndexOptions = { rpcUrl: string; protect: Address; usdc: Address; fromBlock: bigint; intervalMs?: number; chunk?: bigint; onError?: (e: Error) => void };

export function createProtectIndex(opts: ProtectIndexOptions) {
  const pub: any = createPublicClient({ transport: http(opts.rpcUrl, { timeout: 60_000, retryCount: 2 }), cacheTime: 0 });
  const payments = new Map<string, IndexedPayment>();
  const merchants = new Map<string, IndexedMerchant>();
  const disputedAt = new Map<string, number>();
  const refunds = new Map<string, { at: number; usdc: bigint }>();
  const stamps = new Map<bigint, number>();
  let next = opts.fromBlock;
  let head = 0n;
  let ready = false;
  let busy = false;
  let stopped = false;
  let lastError: string | null = null;

  const stamp = async (b: bigint) => {
    if (!stamps.has(b)) stamps.set(b, Number((await pub.getBlock({ blockNumber: b })).timestamp));
    return stamps.get(b)!;
  };
  const readPayment = async (id: Hex) => {
    const [p, deadline] = await Promise.all([
      pub.readContract({ address: opts.protect, abi: protectIndexAbi, functionName: 'payment', args: [id] }),
      pub.readContract({ address: opts.protect, abi: protectIndexAbi, functionName: 'deadline', args: [id] }),
    ]);
    const row: IndexedPayment = {
      id, buyer: p.buyer, merchant: p.merchant, token: p.token, arbiter: p.arbiter, amount: p.amount, claim: p.claim,
      paidAt: Number(p.paidAt), windowEnd: Number(p.windowEnd), disputedAt: Number(p.disputedAt), contestedAt: Number(p.contestedAt),
      usedUnits: Number(p.usedUnits), totalUnits: Number(p.totalUnits), penaltyBps: Number(p.penaltyBps), bonded: p.bonded,
      state: STATES[Number(p.state)], ref: p.ref, deadline: Number(deadline),
    };
    payments.set(id.toLowerCase(), row);
    return row;
  };
  const readMerchant = async (m: Address) => {
    const call = (functionName: string, args: unknown[]) => pub.readContract({ address: opts.protect, abi: protectIndexAbi, functionName, args });
    const [t, r, staked, locked, slashed] = await Promise.all([
      call('terms', [m]), call('record', [m]), call('bond', [m, opts.usdc]), call('bondLocked', [m, opts.usdc]), call('slashed', [m, opts.usdc]),
    ]);
    const [arbiter, window, penaltyBps, bondMode] = t as [Address, bigint, number, boolean];
    const rec = (r as bigint[]).map(Number);
    merchants.set(m.toLowerCase(), {
      merchant: m,
      terms: arbiter === '0x0000000000000000000000000000000000000000' ? null : { arbiter, windowSeconds: Number(window), penaltyBps: Number(penaltyBps), bondMode },
      record: { payments: rec[0], disputes: rec[1], refundedByMerchant: rec[2], lostByDefault: rec[3], lostByRuling: rec[4], won: rec[5], arbiterTimeouts: rec[6] },
      bond: { staked: staked as bigint, locked: locked as bigint, free: (staked as bigint) - (locked as bigint), slashed: slashed as bigint },
    });
  };

  const tick = async () => {
    if (busy || stopped) return;
    busy = true;
    try {
      head = await pub.getBlockNumber();
      while (next <= head) {
        const to = next + (opts.chunk ?? 10_000n) - 1n < head ? next + (opts.chunk ?? 10_000n) - 1n : head;
        const raw = await pub.getLogs({ address: opts.protect, fromBlock: next, toBlock: to });
        const logs = parseEventLogs({ abi: protectIndexAbi, logs: raw }) as any[];
        const ids = new Set<Hex>();
        const ms = new Set<Address>();
        for (const l of logs) {
          const a = l.args;
          if (a.id) ids.add(a.id);
          if (a.merchant) ms.add(a.merchant);
          if (l.eventName === 'Disputed') disputedAt.set(String(a.id).toLowerCase(), await stamp(l.blockNumber));
          if (l.eventName === 'Refunded') refunds.set(String(a.id).toLowerCase(), { at: await stamp(l.blockNumber), usdc: (a.refund as bigint) + (a.penalty as bigint) });
        }
        for (const id of ids) ms.add((await readPayment(id)).merchant);
        await Promise.all([...ms].map(readMerchant));
        next = to + 1n;
      }
      ready = true;
      lastError = null;
    } catch (e: any) {
      lastError = String(e?.shortMessage ?? e?.message ?? e).split('\n')[0];
      opts.onError?.(e);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(tick, opts.intervalMs ?? 3000);
  const first = tick();

  return {
    /** Resolves after the first full sweep (the server answers "indexing" until then). */
    ready: () => first.then(() => ready),
    status: () => ({ ready, block: head.toString(), indexedTo: (next - 1n).toString(), error: lastError }),
    summary(): ProtectSummary {
      const all = [...payments.values()];
      let refundedUsdc = 0n;
      for (const [id, r] of refunds) if (payments.get(id)?.token.toLowerCase() === opts.usdc.toLowerCase()) refundedUsdc += r.usdc;
      return {
        open: all.filter((p) => p.state === 'Disputed' || p.state === 'Contested').length,
        refunded: refunds.size,
        refundedUsdc,
        pairs: [...disputedAt.entries()].map(([id, at]) => ({ disputedAt: at, refundedAt: refunds.get(id)?.at ?? null })),
      };
    },
    paymentsOf: (buyer: Address) => [...payments.values()].filter((p) => p.buyer.toLowerCase() === buyer.toLowerCase()).sort((a, b) => b.paidAt - a.paidAt),
    payment: (id: Hex) => payments.get(id.toLowerCase()) ?? null,
    /** Merchants that published terms. */
    merchants: () => [...merchants.values()].filter((m) => m.terms),
    tick,
    stop: () => { stopped = true; clearInterval(timer); },
  };
}
export type ProtectIndex = ReturnType<typeof createProtectIndex>;
