// x402 (v2, "exact" scheme on EVM) for Noren invoices: an AI agent or any HTTP client pays a Noren invoice in USDC on
// Base with one signed EIP-3009 authorization, no wallet UI. Noren is its own facilitator: it verifies the
// authorization (signature, payee, amount, time window, unused nonce) and settles it on chain with USDC's
// transferWithAuthorization from a relayer key, then marks the invoice paid. Spec: github.com/coinbase/x402
// (specs/x402-specification-v2.md, specs/schemes/exact/scheme_exact_evm.md, specs/transports-v2/http.md).
//   GET /x402/invoices/<id>                      -> 402, PAYMENT-REQUIRED: base64(PaymentRequired)
//   GET /x402/invoices/<id> + PAYMENT-SIGNATURE  -> 200, PAYMENT-RESPONSE: base64(SettleResponse), or 402 with why
// Copyright (c) 2026 Nivesh Gajengi. MIT License.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createPublicClient, createWalletClient, getAddress, http, isAddress, parseAbi, verifyTypedData, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

export const X402_VERSION = 2;
export const BASE_NETWORK = 'eip155:8453';
const usdcAbi = parseAbi([
  'function name() view returns (string)',
  'function version() view returns (string)',
  'function authorizationState(address authorizer, bytes32 nonce) view returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, bytes signature)',
  'event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
]);
export const TRANSFER_WITH_AUTHORIZATION = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' }, { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' },
  ],
} as const;

export type Requirement = { scheme: 'exact'; network: string; amount: string; asset: Address; payTo: Address; maxTimeoutSeconds: number; extra: { name: string; version: string } };
export type PaymentRequired = { x402Version: number; error?: string; resource: { url: string; description: string; mimeType: string; serviceName?: string }; accepts: Requirement[] };
export type Authorization = { from: Address; to: Address; value: string; validAfter: string; validBefore: string; nonce: Hex };
export type PaymentPayload = { x402Version: number; resource?: PaymentRequired['resource']; accepted: Requirement; payload: { signature: Hex; authorization: Authorization } };
export type SettleResponse = { success: boolean; errorReason?: string; payer?: Address; transaction: Hex | ''; network: string; amount?: string };

export const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64');
export const unb64 = <T,>(s: string): T => JSON.parse(Buffer.from(s, 'base64').toString('utf8')) as T;

export function requirementFor(a: { amount: bigint; usdc: Address; payTo: Address; name: string; version: string; network?: string; timeout?: number }): Requirement {
  return { scheme: 'exact', network: a.network ?? BASE_NETWORK, amount: a.amount.toString(), asset: getAddress(a.usdc), payTo: getAddress(a.payTo), maxTimeoutSeconds: a.timeout ?? 300, extra: { name: a.name, version: a.version } };
}

/** Everything a facilitator checks before settling. Returns the reason it would fail, or null. */
export async function verifyPayment(pub: any, chainId: number, req: Requirement, p: PaymentPayload, now: number): Promise<string | null> {
  if (!p || p.x402Version !== X402_VERSION) return 'unsupported x402Version';
  const a = p.accepted;
  if (!a || a.scheme !== 'exact' || a.network !== req.network) return 'scheme or network does not match';
  if (!isAddress(a.asset) || getAddress(a.asset) !== req.asset || !isAddress(a.payTo) || getAddress(a.payTo) !== req.payTo || a.amount !== req.amount) return 'the accepted requirement is not the one offered';
  const au = p.payload?.authorization;
  if (!au || !isAddress(au.from) || !isAddress(au.to) || !/^0x[0-9a-fA-F]{64}$/.test(au.nonce ?? '')) return 'malformed authorization';
  if (getAddress(au.to) !== req.payTo) return 'authorization pays someone else';
  if (BigInt(au.value) !== BigInt(req.amount)) return 'authorization amount does not match the invoice';
  if (BigInt(au.validAfter) > BigInt(now)) return 'authorization is not valid yet';
  if (BigInt(au.validBefore) <= BigInt(now + 6)) return 'authorization has expired';
  if (BigInt(au.validBefore) > BigInt(now + req.maxTimeoutSeconds + 60)) return 'authorization lives longer than maxTimeoutSeconds';
  const ok = await verifyTypedData({
    address: au.from, signature: p.payload.signature,
    domain: { name: req.extra.name, version: req.extra.version, chainId, verifyingContract: req.asset },
    types: TRANSFER_WITH_AUTHORIZATION, primaryType: 'TransferWithAuthorization',
    message: { from: au.from, to: au.to, value: BigInt(au.value), validAfter: BigInt(au.validAfter), validBefore: BigInt(au.validBefore), nonce: au.nonce },
  }).catch(() => false);
  if (!ok) return 'invalid signature';
  if (await pub.readContract({ address: req.asset, abi: usdcAbi, functionName: 'authorizationState', args: [au.from, au.nonce] })) return 'nonce already used';
  if ((await pub.readContract({ address: req.asset, abi: usdcAbi, functionName: 'balanceOf', args: [au.from] })) < BigInt(au.value)) return 'insufficient USDC';
  return null;
}

/** Settles a verified payment on chain (the relayer pays gas). */
export async function settlePayment(pub: any, relayer: any, req: Requirement, p: PaymentPayload): Promise<SettleResponse> {
  const au = p.payload.authorization;
  const hash = await relayer.writeContract({ address: req.asset, abi: usdcAbi, functionName: 'transferWithAuthorization', chain: null,
    args: [au.from, au.to, BigInt(au.value), BigInt(au.validAfter), BigInt(au.validBefore), au.nonce, p.payload.signature] });
  const r = await pub.waitForTransactionReceipt({ hash });
  return r.status === 'success'
    ? { success: true, payer: getAddress(au.from), transaction: hash, network: req.network, amount: req.amount }
    : { success: false, errorReason: 'settlement reverted', payer: getAddress(au.from), transaction: hash, network: req.network };
}

/** Client side: sign an EIP-3009 authorization for a requirement and build the PAYMENT-SIGNATURE header. */
export async function signPayment(account: ReturnType<typeof privateKeyToAccount>, chainId: number, req: Requirement, now: number, nonce: Hex, resource?: PaymentRequired['resource']): Promise<string> {
  const authorization: Authorization = { from: account.address, to: req.payTo, value: req.amount, validAfter: String(now - 5), validBefore: String(now + req.maxTimeoutSeconds), nonce };
  const signature = await account.signTypedData({
    domain: { name: req.extra.name, version: req.extra.version, chainId, verifyingContract: req.asset },
    types: TRANSFER_WITH_AUTHORIZATION, primaryType: 'TransferWithAuthorization',
    message: { ...authorization, value: BigInt(authorization.value), validAfter: BigInt(authorization.validAfter), validBefore: BigInt(authorization.validBefore) },
  });
  return b64({ x402Version: X402_VERSION, resource, accepted: req, payload: { signature, authorization } } satisfies PaymentPayload);
}

export type X402Invoice = { id: Hex; amount: bigint; payTo: Address; status: string; description?: string };
export type X402Options = {
  rpcUrl: string; usdc: Address; relayerKey: Hex; publicUrl?: string;
  /** Looks up a payable invoice (null when unknown). */
  invoice: (id: Hex) => Promise<X402Invoice | null>;
  /** Records the payment on the invoice once it settled on chain. */
  onPaid: (id: Hex, s: SettleResponse, authorization: Authorization) => Promise<void>;
  /** Which invoice an authorization (payer, nonce) already paid, if any: a used nonce is never credited twice. */
  creditedNonce?: (from: Address, nonce: Hex) => Promise<Hex | null>;
  /** How far back to look for a front-run settlement (default 400 blocks, about 13 minutes on Base: an authorization
   *  lives at most maxTimeoutSeconds, 300 s, plus 60 s, so it can only have been settled inside that window). */
  lookbackBlocks?: bigint;
};

/** If someone else already submitted this exact authorization to USDC (it's public once signed), the money reached the
 *  payee in that transaction: find it by USDC's AuthorizationUsed and Transfer logs, matching payer, payee and amount. */
export async function findSettlement(pub: any, req: Requirement, p: PaymentPayload, lookback = 400n): Promise<SettleResponse | null> {
  const au = p.payload.authorization;
  const head = await pub.getBlock();
  const latest: bigint = head.number;
  // Nothing can settle the authorization before validAfter: start there (Base makes a block every 2 s), capped by lookback.
  const since = BigInt(head.timestamp) > BigInt(au.validAfter) ? (BigInt(head.timestamp) - BigInt(au.validAfter)) / 2n + 5n : 5n;
  const back = since < lookback ? since : lookback;
  const fromBlock = latest > back ? latest - back : 0n;
  const used = await pub.getContractEvents({ address: req.asset, abi: usdcAbi, eventName: 'AuthorizationUsed', args: { authorizer: au.from, nonce: au.nonce }, fromBlock, toBlock: latest });
  for (const u of used as any[]) {
    const r = await pub.getTransactionReceipt({ hash: u.transactionHash });
    const moved = r.logs.some((l: any) => {
      if (l.address.toLowerCase() !== req.asset.toLowerCase() || l.topics.length !== 3) return false;
      const from = getAddress(`0x${l.topics[1].slice(26)}`), to = getAddress(`0x${l.topics[2].slice(26)}`);
      return from === getAddress(au.from) && to === req.payTo && BigInt(l.data) === BigInt(req.amount);
    });
    if (r.status === 'success' && moved) return { success: true, payer: getAddress(au.from), transaction: u.transactionHash, network: req.network, amount: req.amount };
  }
  return null;
}

/** An HTTP handler for the merchant server: returns true when it answered the request. */
export function createX402(o: X402Options) {
  const pub: any = createPublicClient({ transport: http(o.rpcUrl, { timeout: 60_000 }) });
  const relayer: any = createWalletClient({ account: privateKeyToAccount(o.relayerKey), transport: http(o.rpcUrl) });
  let domain: Promise<{ name: string; version: string; chainId: number }> | null = null;
  const dom = () => (domain ??= Promise.all([
    pub.readContract({ address: o.usdc, abi: usdcAbi, functionName: 'name' }), pub.readContract({ address: o.usdc, abi: usdcAbi, functionName: 'version' }), pub.getChainId(),
  ]).then(([name, version, chainId]) => ({ name, version, chainId: Number(chainId) })));
  const inFlight = new Set<string>();
  const reply = (res: ServerResponse, code: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(code, { 'content-type': 'application/json', 'access-control-expose-headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE', ...headers });
    res.end(JSON.stringify(body));
  };
  return async function mount(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const m = /^\/x402\/invoices\/(0x[0-9a-fA-F]{64})$/.exec(new URL(req.url ?? '/', 'http://x').pathname);
    if (!m || req.method !== 'GET') return false;
    const id = m[1].toLowerCase() as Hex;
    const inv = await o.invoice(id);
    if (!inv) { reply(res, 404, { error: 'No such invoice' }); return true; }
    if (inv.status === 'paid' || inv.status === 'refunded') { reply(res, 409, { error: `Invoice is already ${inv.status}` }); return true; }
    const d = await dom();
    const requirement = requirementFor({ amount: inv.amount, usdc: o.usdc, payTo: inv.payTo, name: d.name, version: d.version, network: `eip155:${d.chainId}` });
    const resource = { url: `${o.publicUrl ?? ''}/x402/invoices/${id}`, description: inv.description ?? `Noren invoice ${id.slice(0, 10)}…`, mimeType: 'application/json', serviceName: 'Noren' };
    const required = (error?: string): PaymentRequired => ({ x402Version: X402_VERSION, ...(error ? { error } : {}), resource, accepts: [requirement] });
    const header = req.headers['payment-signature'];
    if (!header || Array.isArray(header)) { const pr = required(); reply(res, 402, pr, { 'PAYMENT-REQUIRED': b64(pr) }); return true; }
    let payload: PaymentPayload;
    try { payload = unb64<PaymentPayload>(header); } catch { const pr = required('PAYMENT-SIGNATURE is not base64 JSON'); reply(res, 402, pr, { 'PAYMENT-REQUIRED': b64(pr) }); return true; }
    const now = Number((await pub.getBlock()).timestamp);
    const problem = await verifyPayment(pub, d.chainId, requirement, payload, now);
    if (problem === 'nonce already used' && o.creditedNonce && !(await o.creditedNonce(payload.payload.authorization.from, payload.payload.authorization.nonce))) {
      // Front-run: this exact authorization was settled by someone else and no invoice was credited with it yet.
      const found = await findSettlement(pub, requirement, payload, o.lookbackBlocks);
      if (found) { await o.onPaid(id, found, payload.payload.authorization); reply(res, 200, { invoice: id, status: 'paid', transaction: found.transaction, payer: found.payer, settledBy: 'someone else' }, { 'PAYMENT-RESPONSE': b64(found) }); return true; }
    }
    if (problem) { const pr = required(problem); reply(res, 402, pr, { 'PAYMENT-REQUIRED': b64(pr) }); return true; }
    if (inFlight.has(id)) { reply(res, 409, { error: 'A payment for this invoice is settling' }); return true; }
    inFlight.add(id);
    try {
      let settled = await settlePayment(pub, relayer, requirement, payload).catch(async (e) => {
        // The authorization may have been submitted by someone else between our check and our transaction.
        const found = await findSettlement(pub, requirement, payload, o.lookbackBlocks);
        if (found) return found;
        throw e;
      });
      if (!settled.success) settled = (await findSettlement(pub, requirement, payload, o.lookbackBlocks)) ?? settled;
      if (!settled.success) { const pr = required(settled.errorReason); reply(res, 402, pr, { 'PAYMENT-REQUIRED': b64(pr), 'PAYMENT-RESPONSE': b64(settled) }); return true; }
      await o.onPaid(id, settled, payload.payload.authorization);
      reply(res, 200, { invoice: id, status: 'paid', transaction: settled.transaction, payer: settled.payer }, { 'PAYMENT-RESPONSE': b64(settled) });
      return true;
    } finally { inFlight.delete(id); }
  };
}
