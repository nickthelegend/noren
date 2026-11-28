import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawn, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createInterface } from 'node:readline'
import { createPublicClient, createWalletClient, http, parseAbi, toHex, type Address } from 'viem'
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts'
import { loadForkDeployment } from '../sdk/src/node.js'

// The Noren MCP server driven over stdio like an MCP client would, against the Base mainnet fork that
// deploy-fork.sh set up (real Chainlink feeds, NorenProtect's demo merchant, a pot made here). Fork only; reverted after.
const rpc = process.env.NOREN_BASE_RPC ?? 'http://127.0.0.1:8720'
const pub = createPublicClient({ transport: http(rpc) }) as any
const customer = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d') // Anvil #1, fork only
let server: ChildProcess
let next = 1
const waiting = new Map<number, (m: any) => void>()
const call = (method: string, params: unknown = {}) => new Promise<any>((resolve) => { const id = next++; waiting.set(id, resolve); server.stdin!.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n') })
const tool = async (name: string, args: Record<string, unknown>) => { const r = await call('tools/call', { name, arguments: args }); return r.result }
let d: any
let snapshot: any
let pot: Address

beforeAll(async () => {
  d = loadForkDeployment()
  if (!d.pots) throw new Error('Setup required: a fork deployment with "pots" (sh scripts/deploy-fork.sh)')
  snapshot = await pub.request({ method: 'evm_snapshot' })
  const wallet = createWalletClient({ account: customer, transport: http(rpc) })
  const friend = privateKeyToAccount(generatePrivateKey()).address
  const factory = parseAbi(['function createPot(string name, address[] members, uint8 approvalsNeeded, uint128 smallSpendLimit, uint64 proposalTtl) returns (address)'])
  const { result, request } = await pub.simulateContract({ account: customer, address: d.pots, abi: factory, functionName: 'createPot', args: ['Flat pot', [customer.address, friend], 2, 20_000_000n, 86400n] })
  await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ ...request, chain: null }) })
  pot = result
  const usdc = parseAbi(['function approve(address,uint256) returns (bool)'])
  const potAbi = parseAbi(['function chipIn(uint256 amount)'])
  await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: d.usdc, abi: usdc, functionName: 'approve', args: [pot, 50_000_000n], chain: null }) })
  await pub.waitForTransactionReceipt({ hash: await wallet.writeContract({ address: pot, abi: potAbi, functionName: 'chipIn', args: [50_000_000n], chain: null }) })
  server = spawn(process.execPath, ['--import', 'tsx', fileURLToPath(new URL('./noren-mcp.ts', import.meta.url))], { env: { ...process.env, NOREN_RPC: rpc }, stdio: ['pipe', 'pipe', 'inherit'] })
  createInterface({ input: server.stdout! }).on('line', (l) => { const m = JSON.parse(l); waiting.get(m.id)?.(m); waiting.delete(m.id) })
})
afterAll(async () => { server?.kill(); if (snapshot) await pub.request({ method: 'evm_revert', params: [snapshot] }) })

describe('Noren MCP server (stdio) on the Base fork', () => {
  it('initializes and lists six read-only tools', async () => {
    const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } })
    expect(init.result.serverInfo.name).toBe('noren')
    expect(init.result.capabilities.tools).toBeDefined()
    const list = await call('tools/list')
    expect(list.result.tools.map((t: any) => t.name).sort()).toEqual(['noren_merchant', 'noren_network', 'noren_pot', 'noren_pot_check_spend', 'noren_protected_payment', 'noren_stock_quote'])
  })
  it('reads the network and contracts', async () => {
    const r = await tool('noren_network', {})
    expect(r.structuredContent.chainId).toBe(8453)
    expect(r.structuredContent.contracts.pots.toLowerCase()).toBe(d.pots.toLowerCase())
  })
  it('quotes a stock from Chainlink and the fork makers', async () => {
    const r = await tool('noren_stock_quote', { symbol: 'NVDA', usd: 25 })
    expect(r.isError).toBeUndefined()
    expect(r.structuredContent.priceUsd).toBeGreaterThan(1)
    expect(r.structuredContent.makerBid).toMatch(/USDC$/) // the fork makers hold USDC, so they buy
    console.log('quote', JSON.stringify(r.structuredContent))
  })
  it('reads the demo merchant\'s protection terms and record', async () => {
    const r = await tool('noren_merchant', { merchant: d.protectDemo.merchant })
    expect(r.structuredContent).toMatchObject({ protected: true, terms: { windowDays: 7, penaltyPercent: 10, bondMode: true } })
    const none = await tool('noren_merchant', { merchant: customer.address })
    expect(none.structuredContent.protected).toBe(false)
  })
  it('reads a pot and checks spends against its rules', async () => {
    const p = await tool('noren_pot', { pot })
    expect(p.structuredContent).toMatchObject({ name: 'Flat pot', balance: '50 USDC', rules: { approvalsNeeded: 2, of: 2, smallSpendLimit: '20 USDC' } })
    expect((await tool('noren_pot_check_spend', { pot, member: customer.address, amount: 15 })).structuredContent.verdict).toBe('goes out now')
    expect((await tool('noren_pot_check_spend', { pot, member: customer.address, amount: 40 })).structuredContent.verdict).toBe('needs 2 approvals')
    expect((await tool('noren_pot_check_spend', { pot, member: '0x000000000000000000000000000000000000dEaD', amount: 5 })).structuredContent.verdict).toBe('refused')
    expect((await tool('noren_pot', { pot: d.usdc })).structuredContent.isNorenPot).toBe(false)
  })
  it('fails loudly on bad input instead of guessing', async () => {
    const r = await tool('noren_protected_payment', { id: '0x1234' })
    expect(r.isError).toBe(true)
    const missing = await tool('noren_protected_payment', { id: toHex(1n, { size: 32 }) })
    expect(missing.structuredContent.found).toBe(false)
  })
})
