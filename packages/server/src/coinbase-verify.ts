/**
 * Coinbase Verifications on Base: the identity signal Noren's reputation uses on Base (the ETHGlobal build used World ID).
 * Coinbase attests, with EAS on Base, that an address belongs to a Coinbase account that passed identity checks
 * ("Verified Account", schema `bool verifiedAccount`) and which country it was verified in ("Verified Country",
 * schema `string verifiedCountry`). Noren reads both from Base mainnet state (a fork carries the same state):
 *   - a valid Verified Account attestation makes the wallet a verified human on NorenReputation (+50 points, one per
 *     attestation uid: the uid is the nullifier), and records a private attestation (kind 0, the uid behind a salted
 *     commitment);
 *   - a Verified Country of "US" is refused: Noren does not serve US users (Base Stocks Maxxing eligibility).
 * Checks: the indexer's uid, then EAS.getAttestation: attester == Coinbase's attester, not revoked, not expired, the
 * recipient is the wallet, and the schema matches. Addresses verified 2026-11-22 on Base mainnet.
 */
import { createPublicClient, decodeAbiParameters, http, parseAbi, type Address, type Hex } from 'viem';

export const COINBASE_VERIFICATIONS = {
  /** Coinbase's attestation indexer (proxy) on Base. */
  indexer: '0x2c7eE1E5f416dfF40054c27A62f7B357C4E8619C' as Address,
  /** EAS on Base (OP Stack predeploy). */
  eas: '0x4200000000000000000000000000000000000021' as Address,
  /** The attester Coinbase signs Verifications with. */
  attester: '0x357458739F90461b99789350868CD7CF330Dd7EE' as Address,
  verifiedAccountSchema: '0xf8b05c79f090979bf4a80270aba232dff11a10d9ca55c4f88de95317970f0de9' as Hex,
  verifiedCountrySchema: '0x1801901fabd0e6189356b4fb52bb0ab855276d84f7ec140839fbd1f6801ca065' as Hex,
};

const indexerAbi = parseAbi(['function getAttestationUid(address recipient, bytes32 schemaUid) view returns (bytes32)']);
const easAbi = parseAbi([
  'struct Attestation { bytes32 uid; bytes32 schema; uint64 time; uint64 expirationTime; uint64 revocationTime; bytes32 refUID; address recipient; address attester; bool revocable; bytes data; }',
  'function getAttestation(bytes32 uid) view returns (Attestation)',
]);

export type CoinbaseVerification = { verifiedAccount: { uid: Hex; time: number } | null; country: string | null; reason?: string };

async function valid(pub: any, recipient: Address, schema: Hex, now: bigint) {
  const uid = (await pub.readContract({ address: COINBASE_VERIFICATIONS.indexer, abi: indexerAbi, functionName: 'getAttestationUid', args: [recipient, schema] })) as Hex;
  if (BigInt(uid) === 0n) return { ok: false as const, reason: 'no attestation' };
  const a = await pub.readContract({ address: COINBASE_VERIFICATIONS.eas, abi: easAbi, functionName: 'getAttestation', args: [uid] });
  if (a.attester.toLowerCase() !== COINBASE_VERIFICATIONS.attester.toLowerCase()) return { ok: false as const, reason: 'not attested by Coinbase' };
  if (a.schema.toLowerCase() !== schema.toLowerCase() || a.recipient.toLowerCase() !== recipient.toLowerCase()) return { ok: false as const, reason: 'attestation does not match this wallet' };
  if (a.revocationTime !== 0n) return { ok: false as const, reason: 'revoked' };
  if (a.expirationTime !== 0n && a.expirationTime <= now) return { ok: false as const, reason: 'expired' };
  return { ok: true as const, uid, time: Number(a.time), data: a.data as Hex };
}

/** The wallet's Coinbase Verifications on Base, read from `rpcUrl` (Base mainnet, or a fork of it). */
export async function coinbaseVerification(rpcUrl: string, recipient: Address): Promise<CoinbaseVerification> {
  const pub: any = createPublicClient({ transport: http(rpcUrl), cacheTime: 0 });
  const now = (await pub.getBlock()).timestamp as bigint;
  const [acct, ctry] = await Promise.all([
    valid(pub, recipient, COINBASE_VERIFICATIONS.verifiedAccountSchema, now),
    valid(pub, recipient, COINBASE_VERIFICATIONS.verifiedCountrySchema, now),
  ]);
  const country = ctry.ok ? (decodeAbiParameters([{ type: 'string' }], ctry.data)[0] as string).trim().toUpperCase() : null;
  return { verifiedAccount: acct.ok ? { uid: acct.uid, time: acct.time } : null, country, ...(acct.ok ? {} : { reason: `Coinbase Verified Account: ${acct.reason}` }) };
}
