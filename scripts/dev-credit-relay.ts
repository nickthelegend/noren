/**
 * The credit relay on Base. NorenCredit (stock collateral, packages/stocks) and NorenCreditLine (the spendable line that
 * pays merchants, packages/credit-line) both live on Base; each accepts reports only from its `forwarder`. This keeper
 * is that forwarder on both contracts. It reads one contract's events and writes the matching report on the other:
 *   NorenCredit  CreditLineOpened(borrower, lineId, limit, expiry)  ->  NorenCreditLine.onReport(borrower, lineId, limit, expiry)
 *   NorenCredit  CreditLineClosed(lineId)                            ->  NorenCreditLine.onReport(borrower, lineId, 0, expiry)  (freeze)
 *   NorenCreditLine Drawn / Repaid(lineId)                           ->  NorenCredit.onReport(lineId, drawn, repaid, asOf)
 * The report formats are the ones the ETHGlobal build's Chainlink CRE workflow carried between two chains. Here no chain
 * boundary is crossed, so a keeper does the same job; on the fork it is Anvil #8 (unlocked), on Base mainnet a hot key.
 * Every write is logged with its transaction; nothing is invented.
 */
import { createPublicClient, encodeAbiParameters, encodeFunctionData, http, parseAbi, parseAbiItem, parseAbiParameters, type Address, type Hex } from 'viem';

const opened = parseAbiItem('event CreditLineOpened(address indexed borrower, bytes32 indexed lineId, uint256 limitUsdc6, uint64 expiry, uint256 collateralValueUsd8)');
const closed = parseAbiItem('event CreditLineClosed(bytes32 indexed lineId)');
const drawn = parseAbiItem('event Drawn(bytes32 indexed lineId, uint256 amount, bytes32 invoiceId, address merchant)');
const repaid = parseAbiItem('event Repaid(bytes32 indexed lineId, uint256 amount)');
const receiverAbi = parseAbi(['function onReport(bytes metadata, bytes report)']);
const lineAbi = parseAbi([
  'struct Line { address borrower; uint64 expiry; uint64 updatedAt; bool closed; uint256 limitUsdc6; uint256 drawnUsdc6; uint256 repaidUsdc6; bool unsecured; }',
  'function lines(bytes32 lineId) view returns (Line)',
  'function utilisation(bytes32 lineId) view returns (uint256 drawnUsdc6, uint256 repaidUsdc6, uint64 asOf)',
]);
/** NorenCreditLine.onReport kind 1 (128 bytes, unversioned) and NorenCredit.onReport (the utilisation snapshot). */
const LINE_REPORT = parseAbiParameters('address borrower, bytes32 lineId, uint256 limitUsdc6, uint64 expiry');
const CREDIT_REPORT = parseAbiParameters('bytes32 lineId, uint256 drawnUsdc6, uint256 repaidUsdc6, uint64 asOf');

export type RelayEntry = { at: number; direction: 'credit->line' | 'line->credit'; event: string; lineId: Hex; tx: Hex; summary: string };

export function startCreditRelay(opts: { rpcUrl: string; credit: Address; creditLine: Address; relayer: Address; fromBlock: bigint; intervalMs?: number; log?: (s: string) => void }) {
  const log = opts.log ?? console.log;
  const c: any = createPublicClient({ transport: http(opts.rpcUrl), cacheTime: 0 });
  const entries: RelayEntry[] = [];
  let next = opts.fromBlock, busy = false, stopped = false;
  const write = async (to: Address, report: Hex) => {
    const hash = await c.request({ method: 'eth_sendTransaction', params: [{ from: opts.relayer, to, data: encodeFunctionData({ abi: receiverAbi, functionName: 'onReport', args: ['0x', report] }) }] }) as Hex;
    const r = await c.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error(`onReport reverted: ${hash}`);
    return hash;
  };
  const record = (e: Omit<RelayEntry, 'at'>) => { entries.unshift({ ...e, at: Math.floor(Date.now() / 1000) }); entries.length = Math.min(entries.length, 200); log(`Credit relay: ${e.summary} (tx ${e.tx})`); };
  const tick = async () => {
    if (busy || stopped) return; busy = true;
    try {
      const head: bigint = await c.getBlockNumber();
      if (next > head) return;
      const range = { fromBlock: next, toBlock: head };
      const [o, x, d, p] = await Promise.all([
        c.getLogs({ address: opts.credit, event: opened, ...range }), c.getLogs({ address: opts.credit, event: closed, ...range }),
        c.getLogs({ address: opts.creditLine, event: drawn, ...range }), c.getLogs({ address: opts.creditLine, event: repaid, ...range }),
      ]);
      for (const l of o) {
        const { borrower, lineId, limitUsdc6, expiry } = l.args;
        const tx = await write(opts.creditLine, encodeAbiParameters(LINE_REPORT, [borrower, lineId, limitUsdc6, expiry]));
        record({ direction: 'credit->line', event: 'CreditLineOpened', lineId, tx, summary: `line ${lineId.slice(0, 10)}… opened on NorenCreditLine for ${borrower}, ${Number(limitUsdc6) / 1e6} USDC` });
      }
      for (const l of x) {
        const line = await c.readContract({ address: opts.creditLine, abi: lineAbi, functionName: 'lines', args: [l.args.lineId] });
        if (line.borrower === '0x0000000000000000000000000000000000000000' || line.closed) continue;
        const tx = await write(opts.creditLine, encodeAbiParameters(LINE_REPORT, [line.borrower, l.args.lineId, 0n, line.expiry]));
        record({ direction: 'credit->line', event: 'CreditLineClosed', lineId: l.args.lineId, tx, summary: `line ${l.args.lineId.slice(0, 10)}… frozen on NorenCreditLine (collateral released)` });
      }
      const touched = new Set<Hex>([...d, ...p].map((l: any) => l.args.lineId as Hex));
      for (const lineId of touched) {
        const [drawnUsdc6, repaidUsdc6, asOf] = await c.readContract({ address: opts.creditLine, abi: lineAbi, functionName: 'utilisation', args: [lineId] });
        const tx = await write(opts.credit, encodeAbiParameters(CREDIT_REPORT, [lineId, drawnUsdc6, repaidUsdc6, asOf]));
        record({ direction: 'line->credit', event: 'Drawn/Repaid', lineId, tx, summary: `line ${lineId.slice(0, 10)}… utilisation to NorenCredit: drawn ${Number(drawnUsdc6) / 1e6}, repaid ${Number(repaidUsdc6) / 1e6} USDC` });
      }
      next = head + 1n;
    } catch (e: any) { log(`Credit relay: ${String(e?.shortMessage ?? e?.message ?? e).split('\n')[0]}`); }
    finally { busy = false; }
  };
  const timer = setInterval(() => void tick(), opts.intervalMs ?? 1500);
  void tick();
  return { entries: () => entries, stop: () => { stopped = true; clearInterval(timer); }, tick };
}
