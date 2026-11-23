import { beforeAll, afterAll, describe, it, expect } from 'vitest'
import { createPublicClient, createWalletClient, http, keccak256, toHex, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { erc20PermitAbi } from '../src/abi.js'
import { USDC, payProtected, openDispute, resolveByDefault, protectedPayment, protectedPaymentsOf, protectRecord, protectTerms, protectBond, protectTimeline } from '../src/index.js'
import { loadForkDeployment } from '../src/node.js'

// Buyer protection through the SDK on the Base mainnet fork that deploy-fork.sh set up: real USDC, NorenProtect
// from this branch, the demo merchant (Anvil #2) in bond mode with a 1,000 USDC bond and Anvil #6 as arbiter.
// The customer is Anvil #1 (published dev key, fork only). Every change is reverted afterwards.
const setup = 'Setup required: sh scripts/fork.sh && sh scripts/deploy-fork.sh (a deployment with "protect")'
const rpc = process.env.NOREN_BASE_RPC ?? 'http://127.0.0.1:8720'
const customer = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d')
const pub = createPublicClient({ transport: http(rpc) }) as any
const wallet = createWalletClient({ account: customer, transport: http(rpc) })
const bal = (who: Address) => pub.readContract({ address: USDC, abi: erc20PermitAbi, functionName: 'balanceOf', args: [who] }) as Promise<bigint>
const warp = async (s: number) => { await pub.request({ method: 'evm_increaseTime', params: [s] }); await pub.request({ method: 'evm_mine', params: [] }) }

let d: ReturnType<typeof loadForkDeployment> & { protect?: Address; protectDemo?: { merchant: Address; arbiter: Address } }
let snapshot: Hex
beforeAll(async () => {
  try {
    d = loadForkDeployment() as any
    if ((await pub.getChainId()) !== 8453 || !d.protect || !(await pub.getBytecode({ address: d.protect }))) throw new Error(setup)
    snapshot = await pub.request({ method: 'evm_snapshot' })
  } catch { throw new Error(setup) }
})
afterAll(async () => { if (snapshot) await pub.request({ method: 'evm_revert', params: [snapshot] }) })

describe('NorenProtect through the SDK (Base fork)', () => {
  it('reads the demo merchant terms, bond and record from the chain', async () => {
    const m = d.protectDemo!.merchant
    const t = await protectTerms(pub, d.protect!, m)
    expect(t).toEqual({ arbiter: d.protectDemo!.arbiter, windowSeconds: 7 * 86400, penaltyBps: 1000, bondMode: true })
    const b = await protectBond(pub, d.protect!, m, USDC)
    expect(b.staked).toBeGreaterThanOrEqual(1_000_000_000n)
    expect(await protectTerms(pub, d.protect!, customer.address)).toBeNull()
  })

  it('pays a bond-mode merchant at once, then a silent merchant refunds the buyer in 48 h with a slashed penalty', async () => {
    const m = d.protectDemo!.merchant
    const before = await protectRecord(pub, d.protect!, m)
    const m0 = await bal(m)
    const { id } = await payProtected(pub, wallet, d.protect!, { merchant: m, token: USDC, amount: 120_000_000n, ref: keccak256(toHex('sdk-test-order')) })
    expect((await bal(m)) - m0).toBe(120_000_000n)
    let p = await protectedPayment(pub, d.protect!, id)
    expect(p).toMatchObject({ state: 'Held', bonded: true, amount: 120_000_000n, buyer: customer.address })
    expect(protectTimeline(p, p.paidAt).map((s) => s.key)).toEqual(['paid', 'window'])
    expect((await protectedPaymentsOf(pub, d.protect!, customer.address, BigInt(d.deployBlock!))).map((x) => x.id)).toContain(id)

    await openDispute(pub, wallet, d.protect!, id, 0, 'no video was delivered')
    p = await protectedPayment(pub, d.protect!, id)
    expect(p.state).toBe('Disputed')
    expect(p.deadline).toBe(p.disputedAt + 48 * 3600)
    await expect(resolveByDefault(pub, wallet, d.protect!, id)).rejects.toThrow()

    await warp(48 * 3600 + 1)
    const b0 = await bal(customer.address)
    await resolveByDefault(pub, wallet, d.protect!, id)
    expect((await bal(customer.address)) - b0).toBe(132_000_000n) // 120 refunded + 10% slashed from the bond
    p = await protectedPayment(pub, d.protect!, id)
    expect(p.state).toBe('Refunded')
    expect(protectTimeline(p, p.disputedAt + 48 * 3600).map((s) => s.key)).toEqual(['paid', 'dispute', 'reply', 'refunded'])
    const after = await protectRecord(pub, d.protect!, m)
    expect(after.payments - before.payments).toBe(1)
    expect(after.lostByDefault - before.lostByDefault).toBe(1)
  })
})
