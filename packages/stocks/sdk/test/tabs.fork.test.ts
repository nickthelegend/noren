import { beforeAll, afterAll, beforeEach, afterEach, describe, it, expect } from 'vitest'
import { createPublicClient, createWalletClient, encodeAbiParameters, http, keccak256, toHex, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts'
import { erc20PermitAbi, norenGiftsAbi, norenLiquidityAbi, norenProtectAbi } from '../src/abi.js'
import { STOCKS, USDC, payProtected, openDispute, resolveByDefault, protectedPayment, protectRecord, protectTimeline } from '../src/index.js'
import { loadForkDeployment } from '../src/node.js'

// The Gifts and Disputes tabs end to end, on the Base mainnet fork that deploy-fork.sh set up, with the same contract
// calls, digests and hashes the Noren app makes (packages/mobile/src/chain/gifts.ts, packages/stocks/sdk/src/protect.ts).
// Real USDC in the real Aave V3 pool, real NVDAc bought from Noren's Aqua makers, NorenProtect with the demo merchant
// (Anvil #2, bond mode) and its named arbiter (Anvil #6), both driven by impersonation on the fork only. The Pay tab
// (USDC, stocks, credit against stocks) is sdk.fork.test.ts and aqua.fork.test.ts. Every change is reverted afterwards.
const setup = 'Setup required: sh scripts/fork.sh && sh scripts/deploy-fork.sh (a deployment with "gifts" and "protect")'
const rpc = process.env.NOREN_BASE_RPC ?? 'http://127.0.0.1:8720'
const customer = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d') // Anvil #1, fork only
const pub = createPublicClient({ transport: http(rpc) }) as any
const bal = (token: Address, who: Address) => pub.readContract({ address: token, abi: erc20PermitAbi, functionName: 'balanceOf', args: [who] }) as Promise<bigint>
const now = async () => Number((await pub.getBlock()).timestamp)
const warp = async (s: number) => { await pub.request({ method: 'evm_increaseTime', params: [s] }); await pub.request({ method: 'evm_mine', params: [] }) }

/** Sends as a key, or as an impersonated address; fails loudly on a revert, like the app's send(). */
async function send(from: PrivateKeyAccount | Address, address: Address, abi: any, functionName: string, args: readonly unknown[]) {
  const account = typeof from === 'string' ? from : from
  if (typeof from === 'string') await pub.request({ method: 'anvil_impersonateAccount', params: [from] })
  try {
    const wallet = createWalletClient({ account: account as any, transport: http(rpc) })
    await pub.simulateContract({ account: account as any, address, abi, functionName, args })
    const hash = await wallet.writeContract({ address, abi, functionName, args, chain: null } as any)
    const r = await pub.waitForTransactionReceipt({ hash })
    if (r.status !== 'success') throw new Error(`${functionName} reverted: ${hash}`)
    return r
  } finally {
    if (typeof from === 'string') await pub.request({ method: 'anvil_stopImpersonatingAccount', params: [from] })
  }
}
const eventArg = async (r: any, gifts: Address, eventName: string) => {
  const logs = await pub.getContractEvents({ address: gifts, abi: norenGiftsAbi, eventName, fromBlock: r.blockNumber, toBlock: r.blockNumber })
  return (logs as any[]).find((l) => l.transactionHash === r.transactionHash)!.args
}

let d: any
let snapshot: Hex
beforeAll(async () => {
  try {
    d = loadForkDeployment()
    if ((await pub.getChainId()) !== 8453 || !d.gifts || !d.protect || !(await pub.getBytecode({ address: d.gifts })) || !(await pub.getBytecode({ address: d.protect }))) throw new Error(setup)
    await pub.request({ method: 'evm_mine', params: [] })
    offset = Number((await pub.getBlock()).timestamp) - Math.floor(Date.now() / 1000)
    snapshot = await pub.request({ method: 'evm_snapshot' })
  } catch { throw new Error(setup) }
})
afterAll(async () => { if (snapshot) { await pub.request({ method: 'evm_revert', params: [snapshot] }); await rewind() } })
// Each test starts at the fork's own time: a warp in one test (30 days for the time-lock) would leave Chainlink's
// frozen round older than the makers' 25 h limit, and the next stock purchase would fall back to USDC by design.
let perTest: Hex
beforeEach(async () => { perTest = await pub.request({ method: 'evm_snapshot' }) })
// evm_revert restores state but not anvil's clock offset, so put the clock back too (later suites read fresh prices).
// `offset` is anvil's clock minus the wall clock when this file starts (measured by mining one block); after each revert
// the clock is put back to wall clock + offset, exactly where the other suites expect it.
let offset = 0
const rewind = async () => { await pub.request({ method: 'evm_setTime', params: [Math.floor(Date.now() / 1000) + offset] }) }
afterEach(async () => { await pub.request({ method: 'evm_revert', params: [perTest] }); await rewind() })

describe('Gifts tab (Base fork)', () => {
  it('time-lock: 100 USDC earns Aave interest, the link is claimed by one wallet only, and it opens on the day with the interest', async () => {
    const friend = privateKeyToAccount(generatePrivateKey())
    const thief = privateKeyToAccount(generatePrivateKey())
    for (const a of [friend, thief]) await pub.request({ method: 'anvil_setBalance', params: [a.address, toHex(10n ** 18n)] })
    const linkKey = generatePrivateKey() // what the share link carries
    const t = await now()
    await send(customer, USDC, erc20PermitAbi, 'approve', [d.gifts, 100_000_000n])
    const r = await send(customer, d.gifts, norenGiftsAbi, 'giftTimeLock', [USDC, 100_000_000n, BigInt(t + 30 * 86400), BigInt(t + 60 * 86400), '0x0000000000000000000000000000000000000000', privateKeyToAccount(linkKey).address])
    const { id } = await eventArg(r, d.gifts, 'Gifted')

    // The link key signs claimDigest(id, friend). The same signature can't be replayed for another wallet.
    const digest = (await pub.readContract({ address: d.gifts, abi: norenGiftsAbi, functionName: 'claimDigest', args: [id, friend.address] })) as Hex
    const sig = await privateKeyToAccount(linkKey).sign({ hash: digest })
    await expect(send(thief, d.gifts, norenGiftsAbi, 'claim', [id, thief.address, sig])).rejects.toThrow()
    await send(thief, d.gifts, norenGiftsAbi, 'claim', [id, friend.address, sig]) // anyone may submit it; only the friend gets it
    await expect(send(friend, d.gifts, norenGiftsAbi, 'open', [id, false, 0n])).rejects.toThrow() // still locked

    await warp(30 * 86400 + 1)
    const value = (await pub.readContract({ address: d.gifts, abi: norenGiftsAbi, functionName: 'giftValue', args: [id] })) as bigint
    expect(value).toBeGreaterThan(100_000_000n) // 30 days of real Aave V3 supply interest
    await send(friend, d.gifts, norenGiftsAbi, 'open', [id, false, 0n])
    const got = await bal(USDC, friend.address)
    expect(got).toBeGreaterThan(100_000_000n)
    expect(got).toBeLessThan(102_000_000n) // a month of interest, not a windfall
    console.log(`time-lock gift ${id}: 100 USDC became ${(Number(got) / 1e6).toFixed(6)} USDC after 30 days in Aave V3`)
  })

  it('Secret Santa: four wallets join by invite, the draw is one cycle, sealed picks are revealed, and unwrap delivers NVDAc and USDC', async () => {
    const members = [0, 1, 2].map(() => privateKeyToAccount(generatePrivateKey()))
    for (const a of members) await pub.request({ method: 'anvil_setBalance', params: [a.address, toHex(10n ** 18n)] })
    const all = [customer, ...members]
    const seed = generatePrivateKey(), invite = generatePrivateKey()
    const t = await now()
    // Hours, not days: the fork's Chainlink answers are frozen and the makers refuse a round older than 25 h.
    const r = await send(customer, d.gifts, norenGiftsAbi, 'createCircle', [25_000_000n, BigInt(t + 3600), BigInt(t + 3 * 3600), true, privateKeyToAccount(invite).address, keccak256(encodeAbiParameters([{ type: 'bytes32' }], [seed]))])
    const { id } = await eventArg(r, d.gifts, 'CircleCreated')
    for (const m of all) {
      const digest = (await pub.readContract({ address: d.gifts, abi: norenGiftsAbi, functionName: 'joinDigest', args: [id, m.address] })) as Hex
      await send(m, d.gifts, norenGiftsAbi, 'joinCircle', [id, await privateKeyToAccount(invite).sign({ hash: digest })])
    }
    const outsider = privateKeyToAccount(generatePrivateKey())
    await pub.request({ method: 'anvil_setBalance', params: [outsider.address, toHex(10n ** 18n)] })
    const forged = await outsider.sign({ hash: (await pub.readContract({ address: d.gifts, abi: norenGiftsAbi, functionName: 'joinDigest', args: [id, outsider.address] })) as Hex })
    await expect(send(outsider, d.gifts, norenGiftsAbi, 'joinCircle', [id, forged])).rejects.toThrow() // no invite, no seat

    await warp(3600 + 1)
    await send(customer, USDC, erc20PermitAbi, 'approve', [d.gifts, 100_000_000n]) // organiser pays 4 × 25 USDC
    await send(customer, d.gifts, norenGiftsAbi, 'draw', [id, seed])
    const giftee = new Map<string, Address>()
    for (const m of all) giftee.set(m.address, (await pub.readContract({ address: d.gifts, abi: norenGiftsAbi, functionName: 'gifteeOf', args: [id, m.address] })) as Address)
    // One cycle: everyone gives to someone else, and everyone receives exactly once.
    expect(new Set(giftee.values()).size).toBe(4)
    for (const [santa, g] of giftee) expect(g).not.toBe(santa)

    // Two santas seal NVDAc, two seal USDC; the salt stays with the santa (the phone, in the app).
    const picks = all.map((m, i) => ({ m, token: (i % 2 === 0 ? STOCKS.NVDA : USDC) as Address, salt: generatePrivateKey() }))
    for (const p of picks) await send(p.m, d.gifts, norenGiftsAbi, 'commitPick', [id, keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }], [p.token, p.salt, p.m.address, id]))])
    await expect(send(picks[1].m, d.gifts, norenGiftsAbi, 'revealPick', [id, STOCKS.NVDA, picks[1].salt])).rejects.toThrow() // can't change a sealed pick
    await warp(2 * 3600)
    for (const p of picks) await send(p.m, d.gifts, norenGiftsAbi, 'revealPick', [id, p.token, p.salt])
    // The makers start with USDC only, so they hold no NVDAc to sell until someone pays or sells with it. Here the
    // customer sells 1 NVDAc to them first (the same call as opening a stock gift as USDC). Without inventory, unwrap
    // delivers USDC instead: the contract's documented fallback.
    await send(customer, STOCKS.NVDA as Address, erc20PermitAbi, 'approve', [d.liquidity, 100_000_000n])
    await send(customer, d.liquidity, norenLiquidityAbi, 'sellExactAsset', [STOCKS.NVDA, 100_000_000n, 0n, customer.address])
    const u = await send(members[2], d.gifts, norenGiftsAbi, 'unwrap', [id])
    const delivered = (await pub.getContractEvents({ address: d.gifts, abi: norenGiftsAbi, eventName: 'Delivered', fromBlock: u.blockNumber, toBlock: u.blockNumber })) as any[]
    expect(delivered).toHaveLength(4)
    for (const p of picks) {
      const dl = delivered.find((x) => x.args.santa === p.m.address)!
      expect(dl.args.giftee).toBe(giftee.get(p.m.address))
      expect(dl.args.token.toLowerCase()).toBe(p.token.toLowerCase())
      expect(await bal(p.token, dl.args.giftee)).toBeGreaterThanOrEqual(dl.args.amount)
      if (p.token === USDC) expect(dl.args.amount).toBe(25_000_000n)
      else expect(dl.args.amount).toBeGreaterThan(0n) // 25 USDC of NVDAc at the maker's Chainlink price (8 decimals)
    }
    console.log('santa deliveries', delivered.map((x) => `${x.args.token === USDC ? 'USDC' : 'NVDAc'} ${x.args.amount}`).join(', '))
  })
})

describe('Disputes tab (Base fork)', () => {
  const pay = async (ref: string) => {
    const wallet = createWalletClient({ account: customer, transport: http(rpc) })
    return (await payProtected(pub, wallet, d.protect, { merchant: d.protectDemo.merchant, token: USDC, amount: 120_000_000n, ref: keccak256(toHex(ref)) })).id
  }
  const wallet = () => createWalletClient({ account: customer, transport: http(rpc) })

  it('the merchant contests within 48 h, the arbiter rules within 72 h: a partial refund comes out of the bond', async () => {
    const m = d.protectDemo.merchant as Address, arbiter = d.protectDemo.arbiter as Address
    const before = await protectRecord(pub, d.protect, m)
    const id = await pay('tabs-contested')
    await openDispute(pub, wallet(), d.protect, id, 1, 'the dress is the wrong size')
    await warp(24 * 3600) // the merchant answers inside its 48 h
    await send(m, d.protect, norenProtectAbi, 'contest', [id, keccak256(toHex('photo of the label: size M, as ordered'))])
    let p = await protectedPayment(pub, d.protect, id)
    expect(p.state).toBe('Contested')
    expect(Number(await pub.readContract({ address: d.protect, abi: norenProtectAbi, functionName: 'deadline', args: [id] }))).toBe(p.contestedAt + 72 * 3600)
    await expect(send(customer, d.protect, norenProtectAbi, 'rule', [id, 60_000_000n])).rejects.toThrow() // only the arbiter
    await expect(resolveByDefault(pub, wallet(), d.protect, id)).rejects.toThrow() // the arbiter still has time

    await warp(48 * 3600)
    const b0 = await bal(USDC, customer.address)
    await send(arbiter, d.protect, norenProtectAbi, 'rule', [id, 60_000_000n])
    const refunded = (await bal(USDC, customer.address)) - b0
    expect(refunded).toBeGreaterThanOrEqual(60_000_000n) // the ruling, plus the merchant's penalty on a lost ruling
    p = await protectedPayment(pub, d.protect, id)
    expect(p.state).toBe('Refunded')
    expect(protectTimeline(p, p.contestedAt + 72 * 3600).map((s) => s.key)).toContain('refunded')
    expect((await protectRecord(pub, d.protect, m)).lostByRuling - before.lostByRuling).toBe(1)
    console.log(`ruled: ${(Number(refunded) / 1e6).toFixed(2)} USDC back to the buyer`)
  })

  it('a silent arbiter: 72 h after the contest anyone settles it, the buyer gets the whole claim and the merchant pays no penalty', async () => {
    const m = d.protectDemo.merchant as Address
    const id = await pay('tabs-arbiter-silent')
    await openDispute(pub, wallet(), d.protect, id, 0, 'never delivered')
    await send(m, d.protect, norenProtectAbi, 'contest', [id, keccak256(toHex('tracking number'))])
    await warp(72 * 3600 + 1)
    await expect(send(d.protectDemo.arbiter, d.protect, norenProtectAbi, 'rule', [id, 0n])).rejects.toThrow() // too late to rule
    const b0 = await bal(USDC, customer.address)
    await resolveByDefault(pub, wallet(), d.protect, id)
    expect((await bal(USDC, customer.address)) - b0).toBe(120_000_000n)
    expect((await protectedPayment(pub, d.protect, id)).state).toBe('Refunded')
  })

  it('the merchant can no longer contest after its 48 h', async () => {
    const id = await pay('tabs-late-merchant')
    await openDispute(pub, wallet(), d.protect, id, 0, 'never delivered')
    await warp(48 * 3600 + 1)
    await expect(send(d.protectDemo.merchant, d.protect, norenProtectAbi, 'contest', [id, keccak256(toHex('late'))])).rejects.toThrow()
  })
})
