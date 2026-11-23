/**
 * Private on-chain attestations besides Reclaim (reclaim.ts records those itself):
 *   GET  /reputation/attestations?address=0x…   the kinds recorded for a wallet, each with its tx (AttestationRecorded logs)
 *   POST /reputation/attest-repayment {address}  the server reads the wallet's repayments on-chain (NorenCredit.history:
 *        3 on-time installments, or NorenBorrow.record: a fully repaid loan) and, if they are there, records an
 *        ONCHAIN_REPAYMENT attestation (kind 5)
 *   GET  /reputation/coinbase?address=0x…        the wallet's Coinbase Verifications on Base (Verified Account, country)
 *   POST /reputation/coinbase-verified {address} a valid Coinbase Verified Account makes the wallet a verified human on
 *        NorenReputation (verifyHuman, the attestation uid as nullifier) and records a private attestation (kind 0);
 *        a Verified Country of US is refused (Noren does not serve US users)
 * Every record uses reclaim-onchain.ts: one fixed public weight per kind, a salted commitment, the salt kept here.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { createPublicClient, encodeAbiParameters, http, keccak256, parseAbi, parseAbiItem, type Address, type Hex } from 'viem';
import { KIND, newSalt, recordKind, type KindName, type OnchainRecord, type OnchainTarget } from './reclaim-onchain.ts';
import { coinbaseVerification } from './coinbase-verify.ts';
import { recordVerifiedHuman as recordVerifiedHumanOnchain } from '../../stocks/sdk/src/earn.ts';

export type AttestationTarget = OnchainTarget & { credit: Address; borrow?: Address; fromBlock?: bigint };
type Row = { address: string; kind: KindName; proofId: string; salt: Hex; onchain: OnchainRecord; at: number };
const KIND_NAMES = Object.keys(KIND) as KindName[];
const isAddress = (a: unknown): a is Address => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);
const recorded = parseAbiItem('event AttestationRecorded(address indexed borrower, uint8 indexed kind, bytes32 commitment)');
const historyAbi = parseAbi([
  'function history(address borrower) view returns (uint32 onTime, uint32 late, uint32 completed, uint32 clean, uint32 defaults)',
  'function record(address account) view returns (uint32 repaidLoans, uint32 liquidations)',
]);

async function readRows(file: string): Promise<Row[]> { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e: any) { if (e.code === 'ENOENT') return []; throw e; } }
async function appendRow(file: string, row: Row) {
  const rows = [...(await readRows(file)), row];
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(rows, null, 2), { mode: 0o600 });
  await chmod(`${file}.tmp`, 0o600);
  await rename(`${file}.tmp`, file);
}

/** Record one kind with a fresh salt, keep the salt in the 0600 store. */
export async function attest(target: OnchainTarget | undefined, storeFile: string, address: Address, kind: KindName, proofId: string): Promise<OnchainRecord> {
  const salt = newSalt();
  let onchain: OnchainRecord;
  try { onchain = await recordKind(target, address, kind, proofId, salt); } catch (e: any) { onchain = { status: 'unavailable', reason: String(e?.shortMessage ?? e?.message ?? e).slice(0, 200) }; }
  if (onchain.status === 'recorded') await appendRow(storeFile, { address: address.toLowerCase(), kind, proofId, salt, onchain, at: Math.floor(Date.now() / 1000) });
  return onchain;
}

/** Coinbase Verified Account: the EAS attestation uid is the proof ID behind the commitment (and the nullifier). */
export const recordVerifiedHuman = (target: OnchainTarget | undefined, storeFile: string, address: Address, uid: string) =>
  attest(target, storeFile, address, 'verifiedHuman', uid);

/** A valid Coinbase Verified Account on Base -> NorenReputation.verifyHuman + a private attestation. US-verified wallets are refused. */
export async function attestCoinbaseVerified(t: AttestationTarget, storeFile: string, address: Address) {
  const v = await coinbaseVerification(t.rpcUrl, address);
  if (v.country === 'US') return { status: 403, body: { error: 'Noren is not available to users in the United States (Coinbase Verified Country: US)', country: v.country } };
  if (!v.verifiedAccount) return { status: 409, body: { verified: false, reason: v.reason ?? 'No Coinbase Verified Account attestation on Base for this wallet. Verify at coinbase.com/onchain-verify, then try again.' } };
  const pub: any = createPublicClient({ transport: http(t.rpcUrl), cacheTime: 0 });
  const already = await pub.readContract({ address: t.reputation, abi: parseAbi(['function nullifierOf(address) view returns (bytes32)']), functionName: 'nullifierOf', args: [address] }).catch(() => '0x0') as Hex;
  let tx: Hex | undefined;
  if (BigInt(already) === 0n) tx = (await recordVerifiedHumanOnchain({ publicClient: pub, addresses: { reputation: t.reputation, rpcUrl: t.rpcUrl } as any, account: address, nullifier: v.verifiedAccount.uid })).tx as Hex;
  const onchain = await recordVerifiedHuman(t, storeFile, address, v.verifiedAccount.uid);
  return { status: 200, body: { verified: true, uid: v.verifiedAccount.uid, country: v.country, verifyHumanTx: tx ?? null, attestation: onchain } };
}

/** Repayments the attester read on-chain: 3 on-time Pay-in-3 installments or a fully repaid NorenBorrow loan. */
export async function attestRepayment(t: AttestationTarget, storeFile: string, address: Address): Promise<OnchainRecord & { onTime?: number; repaidLoans?: number }> {
  const pub: any = createPublicClient({ transport: http(t.rpcUrl) });
  const [h, rec, block]: [readonly number[], readonly number[], bigint] = await Promise.all([
    pub.readContract({ address: t.credit, abi: historyAbi, functionName: 'history', args: [address] }),
    t.borrow ? pub.readContract({ address: t.borrow, abi: historyAbi, functionName: 'record', args: [address] }) : Promise.resolve([0, 0] as const),
    pub.getBlockNumber(),
  ]);
  const onTime = Number(h[0]), repaidLoans = Number(rec[0]);
  if (onTime < 3 && repaidLoans < 1) return { status: 'unavailable', reason: `Not yet: ${onTime} of 3 on-time installments and no fully repaid loan on-chain`, onTime, repaidLoans };
  // The proof ID binds what the attester saw (wallet, counts, block); the salt hides it.
  const proofId = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint32' }, { type: 'uint32' }, { type: 'uint256' }], [address, onTime, repaidLoans, block]));
  return { ...(await attest(t, storeFile, address, 'onchainRepayment', proofId)), onTime, repaidLoans };
}

/** Kinds recorded for a wallet, with the tx of each (from AttestationRecorded logs; no proof data exists on-chain). */
export async function attestationsFor(t: OnchainTarget & { fromBlock?: bigint }, address: Address) {
  const pub = createPublicClient({ transport: http(t.rpcUrl) });
  const logs = await pub.getLogs({ address: t.reputation, event: recorded, args: { borrower: address }, fromBlock: t.fromBlock ?? 0n, toBlock: 'latest' });
  return logs.map((l) => ({ kind: Number(l.args.kind), kindName: KIND_NAMES.find((k) => KIND[k] === Number(l.args.kind)) ?? `kind ${l.args.kind}`, tx: l.transactionHash as Hex, commitment: l.args.commitment as Hex }));
}

const ORIGINS = { has: (o: string) => /^http:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/.test(o) }; // any loopback port (dev)
function send(req: IncomingMessage, res: ServerResponse, status: number, value: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (req.headers.origin && ORIGINS.has(req.headers.origin)) Object.assign(headers, { 'access-control-allow-origin': req.headers.origin, 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' });
  res.writeHead(status, headers);
  res.end(status === 204 ? undefined : JSON.stringify(value));
}

export function createAttestationHandler({ target, storeFile }: { target: AttestationTarget | undefined; storeFile: string }) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const url = new URL(req.url ?? '/', 'http://local');
    if (!url.pathname.startsWith('/reputation/')) return false;
    try {
      if (req.method === 'OPTIONS') return send(req, res, 204, null), true;
      if (!target) return send(req, res, 503, { error: 'Setup required: NorenReputation is not on this stack (pnpm dev:all with packages/stocks)' }), true;
      if (req.method === 'GET' && url.pathname === '/reputation/attestations') {
        const a = url.searchParams.get('address');
        if (!isAddress(a)) return send(req, res, 400, { error: 'address must be a 0x address' }), true;
        return send(req, res, 200, { attestations: await attestationsFor(target, a) }), true;
      }
      if (req.method === 'GET' && url.pathname === '/reputation/coinbase') {
        const a = url.searchParams.get('address');
        if (!isAddress(a)) return send(req, res, 400, { error: 'address must be a 0x address' }), true;
        return send(req, res, 200, await coinbaseVerification(target.rpcUrl, a)), true;
      }
      if (req.method === 'POST' && url.pathname === '/reputation/coinbase-verified') {
        let s = ''; for await (const c of req) { s += c; if (s.length > 2000) throw new Error('Request too large'); }
        const { address } = s ? JSON.parse(s) : {};
        if (!isAddress(address)) return send(req, res, 400, { error: 'address must be a 0x address' }), true;
        const r = await attestCoinbaseVerified(target, storeFile, address);
        return send(req, res, r.status, r.body), true;
      }
      if (req.method === 'POST' && url.pathname === '/reputation/attest-repayment') {
        let s = ''; for await (const c of req) { s += c; if (s.length > 2000) throw new Error('Request too large'); }
        const { address } = s ? JSON.parse(s) : {};
        if (!isAddress(address)) return send(req, res, 400, { error: 'address must be a 0x address' }), true;
        const r = await attestRepayment(target, storeFile, address);
        return send(req, res, r.status === 'recorded' ? 200 : 409, r), true;
      }
      return send(req, res, 404, { error: `No route ${req.method} ${url.pathname}` }), true;
    } catch (e: any) { return send(req, res, 500, { error: String(e?.shortMessage ?? e?.message ?? e).slice(0, 300) }), true; }
  };
}
