// Noren MCP server: read-only tools an AI agent can use to check Noren on Base before it acts, over stdio (MCP,
// JSON-RPC 2.0, protocol 2025-06-18). Every answer is read from the chain at call time; nothing is cached or invented.
//   NOREN_RPC (default https://mainnet.base.org) and NOREN_DEPLOYMENT (a deployments/8453-stocks.json or
//   .fork/deployment.json; default the stocks fork deployment) say which chain and which Noren contracts.
//   npx tsx packages/stocks/mcp/noren-mcp.ts      (add it to an MCP client as a stdio server)
// Tools: noren_network, noren_stock_quote, noren_merchant, noren_protected_payment, noren_pot, noren_pot_check_spend.
// It never signs or sends: an agent acts through the user's own wallet.
// Copyright (c) 2026 Nivesh Gajengi. MIT License.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createPublicClient, formatUnits, http, isAddress, isHex, parseAbi, parseUnits, type Address, type Hex } from 'viem';
import { STOCKS, USDC, protectBond, protectRecord, protectTerms, protectedPayment, protectTimeline } from '../sdk/src/index.js';

const RPC = process.env.NOREN_RPC ?? 'https://mainnet.base.org';
const DEPLOYMENT = process.env.NOREN_DEPLOYMENT ?? fileURLToPath(new URL('../.fork/deployment.json', import.meta.url));
const pub: any = createPublicClient({ transport: http(RPC, { timeout: 30_000 }) });

function deployment(): Record<string, any> {
  try { return JSON.parse(readFileSync(DEPLOYMENT, 'utf8')); }
  catch { throw new Error(`Setup required: no Noren deployment at ${DEPLOYMENT} (set NOREN_DEPLOYMENT to deployments/8453-stocks.json after the mainnet deploy)`); }
}
const need = (d: Record<string, any>, k: string): Address => { if (!d[k]) throw new Error(`Setup required: this deployment has no ${k}`); return d[k]; };

const oracleAbi = parseAbi(['function price(address asset) view returns ((uint256 usd8, uint256 updatedAt, uint80 roundId, bool marketClosed))']);
const liquidityAbi = parseAbi(['function bestAskForAsset(address asset, uint256 assetOut) view returns (bytes32 strategyHash, uint256 usdcIn)', 'function bestQuoteForAsset(address asset, uint256 assetIn) view returns (bytes32 strategyHash, uint256 usdcOut)']);
const potAbi = parseAbi([
  'function name() view returns (string)',
  'function rules() view returns ((uint8 approvalsNeeded, uint128 smallSpendLimit, uint64 proposalTtl))',
  'function members() view returns (address[])',
  'function isMember(address) view returns (bool)',
  'function balance() view returns (uint256)',
  'function totalContributed() view returns (uint256)',
  'function totalSpent() view returns (uint256)',
  'function closed() view returns (bool)',
  'function proposalCount() view returns (uint256)',
  'function proposal(uint256 id) view returns ((address proposer, address to, uint128 amount, uint64 createdAt, uint8 approvals, bool executed, bytes32 memo))',
]);
const factoryAbi = parseAbi(['function isPot(address) view returns (bool)']);
const usd = (x: bigint) => `${formatUnits(x, 6)} USDC`;

async function isNorenPot(pot: Address) {
  const d = deployment();
  if (!d.pots) return null; // older deployment without the factory: read the pot as is
  return (await pub.readContract({ address: d.pots, abi: factoryAbi, functionName: 'isPot', args: [pot] })) as boolean;
}

const TOOLS = [
  {
    name: 'noren_network',
    description: 'Which chain and Noren contracts this server reads (chain id, latest block, contract addresses).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: async () => {
      const d = deployment();
      const [chainId, block] = await Promise.all([pub.getChainId(), pub.getBlockNumber()]);
      return { chainId, block: String(block), network: d.network ?? 'unknown', contracts: { protect: d.protect, gifts: d.gifts, pots: d.pots ?? null, oracle: d.oracle, liquidity: d.liquidity, gateway: d.gateway } };
    },
  },
  {
    name: 'noren_stock_quote',
    description: 'What a Coinbase tokenized stock is worth now (Chainlink through NorenAssetOracle) and what Noren\'s 1inch Aqua makers pay for it (bid) or charge (ask) for a USD amount.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string', enum: Object.keys(STOCKS) }, usd: { type: 'number', exclusiveMinimum: 0 } }, required: ['symbol', 'usd'], additionalProperties: false },
    run: async ({ symbol, usd: amountUsd }: { symbol: keyof typeof STOCKS; usd: number }) => {
      const d = deployment();
      const asset = STOCKS[symbol];
      if (!asset) throw new Error(`Unknown stock ${symbol}; one of ${Object.keys(STOCKS).join(', ')}`);
      const px = (await pub.readContract({ address: need(d, 'oracle'), abi: oracleAbi, functionName: 'price', args: [asset] })) as any;
      const units = (parseUnits(String(amountUsd), 6) * 10n ** 10n) / px.usd8; // 8-decimal stock units for that many USD
      const side = async (fn: 'bestAskForAsset' | 'bestQuoteForAsset') => {
        try {
          const [h, v] = (await pub.readContract({ address: need(d, 'liquidity'), abi: liquidityAbi, functionName: fn, args: [asset, units] })) as [Hex, bigint];
          return BigInt(h) === 0n || v === 0n ? null : usd(v);
        } catch { return null; }
      };
      const [ask, bid] = await Promise.all([side('bestAskForAsset'), side('bestQuoteForAsset')]);
      return {
        symbol, priceUsd: Number(px.usd8) / 1e8, updatedAt: new Date(Number(px.updatedAt) * 1000).toISOString(), marketClosed: px.marketClosed,
        shares: formatUnits(units, 8), makerAsk: ask ?? 'no maker has this stock to sell yet', makerBid: bid ?? 'no maker is buying this stock',
      };
    },
  },
  {
    name: 'noren_merchant',
    description: 'A merchant\'s buyer-protection terms (arbiter, window, penalty, bond mode), its USDC bond and its public dispute record on NorenProtect.',
    inputSchema: { type: 'object', properties: { merchant: { type: 'string', description: '0x address' } }, required: ['merchant'], additionalProperties: false },
    run: async ({ merchant }: { merchant: string }) => {
      if (!isAddress(merchant)) throw new Error('merchant must be a 0x address');
      const protect = need(deployment(), 'protect');
      const [terms, record, bond] = await Promise.all([protectTerms(pub, protect, merchant), protectRecord(pub, protect, merchant), protectBond(pub, protect, merchant, USDC)]);
      if (!terms) return { merchant, protected: false, note: 'This address has no NorenProtect terms: payments to it are not protected.' };
      return { merchant, protected: true, terms: { ...terms, windowDays: terms.windowSeconds / 86400, penaltyPercent: terms.penaltyBps / 100 }, bond: { staked: usd(bond.staked), locked: usd(bond.locked) }, record };
    },
  },
  {
    name: 'noren_protected_payment',
    description: 'One protected payment: its state (Held, Disputed, Contested, Released, Refunded), amounts and the timeline with each deadline (merchant 48 h, arbiter 72 h).',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: '0x payment id (bytes32)' } }, required: ['id'], additionalProperties: false },
    run: async ({ id }: { id: string }) => {
      if (!isHex(id) || id.length !== 66) throw new Error('id must be a 0x-prefixed 32-byte hex payment id');
      const p = await protectedPayment(pub, need(deployment(), 'protect'), id as Hex);
      if (p.state === 'None') return { id, found: false };
      const now = Number((await pub.getBlock()).timestamp);
      return { id, found: true, state: p.state, buyer: p.buyer, merchant: p.merchant, amount: usd(p.amount), bonded: p.bonded, timeline: protectTimeline(p, now).map((s) => ({ ...s, at: new Date(s.at * 1000).toISOString() })) };
    },
  },
  {
    name: 'noren_pot',
    description: 'A group pot (NorenPot): its public rules (k-of-n approvals, the small-spend limit, how long requests stay open), members, balance, and its latest requests.',
    inputSchema: { type: 'object', properties: { pot: { type: 'string', description: '0x pot address' } }, required: ['pot'], additionalProperties: false },
    run: async ({ pot }: { pot: string }) => {
      if (!isAddress(pot)) throw new Error('pot must be a 0x address');
      const known = await isNorenPot(pot);
      if (known === false) return { pot, isNorenPot: false, note: 'This address was not made by this deployment\'s NorenPotFactory.' };
      const r = (k: string, args: unknown[] = []) => pub.readContract({ address: pot, abi: potAbi, functionName: k, args });
      const [name, rules, members, balance, contributed, spent, closed, count] = await Promise.all([r('name'), r('rules'), r('members'), r('balance'), r('totalContributed'), r('totalSpent'), r('closed'), r('proposalCount')]);
      const now = Number((await pub.getBlock()).timestamp);
      const ids = Array.from({ length: Number(count) }, (_, i) => BigInt(i)).reverse().slice(0, 10);
      const requests = await Promise.all(ids.map(async (i) => {
        const x: any = await r('proposal', [i]);
        const open = !closed && !x.executed && now <= Number(x.createdAt) + Number(rules.proposalTtl);
        return { id: String(i), to: x.to, amount: usd(x.amount), approvals: Number(x.approvals), executed: x.executed, open, kind: x.to === '0x0000000000000000000000000000000000000000' ? 'close' : 'spend' };
      }));
      return {
        pot, name, closed, balance: usd(balance), totalContributed: usd(contributed), totalSpent: usd(spent), members,
        rules: { approvalsNeeded: Number(rules.approvalsNeeded), of: members.length, smallSpendLimit: usd(rules.smallSpendLimit), requestsOpenForHours: Number(rules.proposalTtl) / 3600 },
        latestRequests: requests,
      };
    },
  },
  {
    name: 'noren_pot_check_spend',
    description: 'Before asking a pot to pay: what its rules say about a spend of `amount` USDC by `member`. It goes out now, needs N approvals, or is refused (not a member, pot closed, not enough money).',
    inputSchema: { type: 'object', properties: { pot: { type: 'string' }, member: { type: 'string' }, amount: { type: 'number', exclusiveMinimum: 0 } }, required: ['pot', 'member', 'amount'], additionalProperties: false },
    run: async ({ pot, member, amount }: { pot: string; member: string; amount: number }) => {
      if (!isAddress(pot) || !isAddress(member)) throw new Error('pot and member must be 0x addresses');
      if ((await isNorenPot(pot)) === false) return { verdict: 'refused', reason: 'not a NorenPot of this deployment' };
      const r = (k: string, args: unknown[] = []) => pub.readContract({ address: pot, abi: potAbi, functionName: k, args });
      const [isMember, closed, rules, balance] = await Promise.all([r('isMember', [member]), r('closed'), r('rules'), r('balance')]);
      const want = parseUnits(String(amount), 6);
      if (!isMember) return { verdict: 'refused', reason: 'only members can spend from this pot' };
      if (closed) return { verdict: 'refused', reason: 'the pot is closed' };
      if (want <= rules.smallSpendLimit) {
        return want <= balance ? { verdict: 'goes out now', reason: `at or under the small-spend limit of ${usd(rules.smallSpendLimit)}` } : { verdict: 'refused', reason: `the pot holds ${usd(balance)}` };
      }
      return { verdict: `needs ${Number(rules.approvalsNeeded)} approvals`, reason: `above the small-spend limit of ${usd(rules.smallSpendLimit)}; the requester's own approval counts`, moneyThereNow: want <= balance, balance: usd(balance) };
    },
  },
] as const;

// ---------------------------------------------------------------- MCP over stdio (JSON-RPC 2.0, one message per line)
const send = (m: unknown) => process.stdout.write(JSON.stringify(m) + '\n');
const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? x.toString() : x), 2);
async function handle(m: any) {
  const { id, method, params } = m;
  if (id === undefined) return; // a notification (e.g. notifications/initialized)
  try {
    if (method === 'initialize') return send({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'noren', version: '0.1.0' }, instructions: 'Read-only tools for Noren on Base: stock quotes, merchant protection, disputes and group pots. Nothing here signs or sends.' } });
    if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === params?.name);
      if (!tool) return send({ jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool ${params?.name}` } });
      try {
        const out = await (tool.run as (a: any) => Promise<unknown>)(params?.arguments ?? {});
        return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: json(out) }], structuredContent: JSON.parse(json(out)) } });
      } catch (e: any) {
        return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(e?.shortMessage ?? e?.message ?? e) }], isError: true } });
      }
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  } catch (e: any) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e?.message ?? e) } });
  }
}
createInterface({ input: process.stdin }).on('line', (line) => { if (line.trim()) { let m; try { m = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); } void handle(m); } });
