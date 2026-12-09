// An x402 client for agents: pays a Noren invoice URL (GET /x402/invoices/<id>) with one signed USDC authorization.
//   NOREN_AGENT_KEY=0x… npx tsx scripts/x402-pay.ts <url>        # prints the 402 requirements, pays, prints the receipt
// It reads the requirements from the 402, refuses anything but USDC "exact" on Base (eip155:8453) and amounts above
// NOREN_AGENT_MAX_USDC (default 100), signs EIP-3009 TransferWithAuthorization with the agent's key, and sends it in
// PAYMENT-SIGNATURE. The key comes from the environment and is never printed.
// Copyright (c) 2026 Nivesh Gajengi. MIT License.
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { formatUnits, getAddress, type Hex } from 'viem';
import { signPayment, unb64, type PaymentRequired, type SettleResponse } from '../packages/server/src/x402.ts';

const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

export async function payInvoice(url: string, key: Hex, opts: { maxUsdc?: number; now?: () => Promise<number> } = {}) {
  const first = await fetch(url);
  if (first.status !== 402) throw new Error(`${url} answered ${first.status}, not 402: ${(await first.text()).slice(0, 200)}`);
  const header = first.headers.get('payment-required');
  if (!header) throw new Error('No PAYMENT-REQUIRED header');
  const pr = unb64<PaymentRequired>(header);
  const req = pr.accepts.find((a) => a.scheme === 'exact' && a.network === 'eip155:8453' && getAddress(a.asset) === USDC_BASE);
  if (!req) throw new Error(`No USDC "exact" requirement on Base in ${JSON.stringify(pr.accepts)}`);
  const usdc = Number(formatUnits(BigInt(req.amount), 6));
  if (usdc > (opts.maxUsdc ?? 100)) throw new Error(`Refusing to pay ${usdc} USDC: above the agent's limit of ${opts.maxUsdc ?? 100}`);
  const now = opts.now ? await opts.now() : Math.floor(Date.now() / 1000);
  const payment = await signPayment(privateKeyToAccount(key), 8453, req, now, generatePrivateKey() as Hex, pr.resource);
  const paid = await fetch(url, { headers: { 'PAYMENT-SIGNATURE': payment } });
  const body = await paid.json().catch(() => ({}));
  if (paid.status !== 200) throw new Error(`Payment refused (${paid.status}): ${body.error ?? JSON.stringify(body)}`);
  const receipt = unb64<SettleResponse>(paid.headers.get('payment-response') ?? '');
  return { requirement: req, usdc, receipt, body };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.argv[2];
  const key = process.env.NOREN_AGENT_KEY as Hex | undefined;
  if (!url) { console.error('Usage: NOREN_AGENT_KEY=0x… npx tsx scripts/x402-pay.ts <noren server>/x402/invoices/<id>'); process.exit(2); }
  if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) { console.error('Setup required: NOREN_AGENT_KEY (the agent wallet that pays, with USDC on Base)'); process.exit(2); }
  const r = await payInvoice(url, key, { maxUsdc: Number(process.env.NOREN_AGENT_MAX_USDC ?? 100) });
  console.log(`Paid ${r.usdc} USDC to ${r.requirement.payTo}: ${r.receipt.transaction} (${r.receipt.network}); invoice ${r.body.status}`);
}
