// Mirrors packages/mobile/src/chain/protect.ts (keep the two in sync); the web app imports this copy.
/**
 * Buyer protection (NorenProtect): protected payments, disputes and a merchant's public record, on Base.
 * Ported unchanged from packages/stocks/sdk/src/protect.ts (only the import path differs). Every value is read from the chain.
 */
import { erc20Abi, keccak256, toHex, type Address, type Hex, type PublicClient, type WalletClient } from 'viem'
import { norenProtectAbi } from './abi'

export const PROTECT_STATES = ['None', 'Held', 'Disputed', 'Contested', 'Released', 'Refunded'] as const
export type ProtectState = (typeof PROTECT_STATES)[number]
/** Reason codes the apps use when opening a dispute (stored on-chain as a number). */
export const DISPUTE_REASONS = ['Not delivered', 'Not as described', 'Unused prepaid credits', 'Charged twice', 'Other'] as const
export const RESPOND_WINDOW_S = 48 * 3600
export const RULE_WINDOW_S = 72 * 3600

export type ProtectTerms = { arbiter: Address; windowSeconds: number; penaltyBps: number; bondMode: boolean }
export type ProtectRecord = { payments: number; disputes: number; refundedByMerchant: number; lostByDefault: number; lostByRuling: number; won: number; arbiterTimeouts: number }
export type ProtectedPayment = {
  id: Hex; buyer: Address; merchant: Address; token: Address; arbiter: Address; amount: bigint; claim: bigint
  paidAt: number; windowEnd: number; disputedAt: number; contestedAt: number; usedUnits: number; totalUnits: number
  penaltyBps: number; bonded: boolean; state: ProtectState; ref: Hex; deadline: number
}

/** One step of a payment's protection timeline: what happened or what is due, and when. */
export type TimelineStep = { key: string; label: string; at: number; done: boolean; due: boolean }

export async function protectTerms(pub: PublicClient, protect: Address, merchant: Address): Promise<ProtectTerms | null> {
  const [arbiter, window, penaltyBps, bondMode] = (await pub.readContract({ address: protect, abi: norenProtectAbi, functionName: 'terms', args: [merchant] })) as [Address, bigint, number, boolean]
  if (/^0x0{40}$/i.test(arbiter)) return null
  return { arbiter, windowSeconds: Number(window), penaltyBps: Number(penaltyBps), bondMode }
}

export async function protectRecord(pub: PublicClient, protect: Address, merchant: Address): Promise<ProtectRecord> {
  const r = (await pub.readContract({ address: protect, abi: norenProtectAbi, functionName: 'record', args: [merchant] })) as readonly bigint[]
  const [payments, disputes, refundedByMerchant, lostByDefault, lostByRuling, won, arbiterTimeouts] = r.map(Number)
  return { payments, disputes, refundedByMerchant, lostByDefault, lostByRuling, won, arbiterTimeouts }
}

export async function protectBond(pub: PublicClient, protect: Address, merchant: Address, token: Address) {
  const [staked, locked, slashed] = await Promise.all(
    (['bond', 'bondLocked', 'slashed'] as const).map((fn) => pub.readContract({ address: protect, abi: norenProtectAbi, functionName: fn, args: [merchant, token] }) as Promise<bigint>),
  )
  return { staked, locked, free: staked - locked, slashed }
}

export async function protectedPayment(pub: PublicClient, protect: Address, id: Hex): Promise<ProtectedPayment> {
  const [p, deadline] = await Promise.all([
    pub.readContract({ address: protect, abi: norenProtectAbi, functionName: 'payment', args: [id] }) as Promise<any>,
    pub.readContract({ address: protect, abi: norenProtectAbi, functionName: 'deadline', args: [id] }) as Promise<bigint>,
  ])
  return {
    id, buyer: p.buyer, merchant: p.merchant, token: p.token, arbiter: p.arbiter, amount: p.amount, claim: p.claim,
    paidAt: Number(p.paidAt), windowEnd: Number(p.windowEnd), disputedAt: Number(p.disputedAt), contestedAt: Number(p.contestedAt),
    usedUnits: Number(p.usedUnits), totalUnits: Number(p.totalUnits), penaltyBps: Number(p.penaltyBps), bonded: p.bonded,
    state: PROTECT_STATES[Number(p.state)], ref: p.ref, deadline: Number(deadline),
  }
}

/** The payments this buyer made through NorenProtect (from Paid events since `fromBlock`), newest first. */
export async function protectedPaymentsOf(pub: PublicClient, protect: Address, buyer: Address, fromBlock: bigint): Promise<ProtectedPayment[]> {
  const logs = await pub.getContractEvents({ address: protect, abi: norenProtectAbi, eventName: 'Paid', args: { buyer }, fromBlock })
  const ids = [...new Set(logs.map((l: any) => l.args.id as Hex))].reverse()
  return Promise.all(ids.map((id) => protectedPayment(pub, protect, id)))
}

/** The protection timeline: paid → (dispute → merchant reply → arbiter) → refunded or released. */
export function protectTimeline(p: ProtectedPayment, now: number): TimelineStep[] {
  const steps: TimelineStep[] = [{ key: 'paid', label: p.bonded ? 'Paid · merchant paid now, bond locked' : 'Paid · held in escrow', at: p.paidAt, done: true, due: false }]
  if (p.state === 'Held' || p.state === 'Released') {
    steps.push({ key: 'window', label: p.state === 'Released' ? 'Window closed · merchant paid' : 'Dispute window ends', at: p.windowEnd, done: p.state === 'Released', due: p.state === 'Held' })
    return steps
  }
  steps.push({ key: 'dispute', label: 'Dispute opened', at: p.disputedAt, done: true, due: false })
  const reply = p.disputedAt + RESPOND_WINDOW_S
  if (p.contestedAt) {
    steps.push({ key: 'contest', label: 'Merchant contested', at: p.contestedAt, done: true, due: false })
    const rule = p.contestedAt + RULE_WINDOW_S
    steps.push({ key: 'rule', label: p.state === 'Contested' ? 'Arbiter rules by (else you are refunded)' : 'Arbiter step closed', at: rule, done: p.state !== 'Contested', due: p.state === 'Contested' })
  } else {
    steps.push({ key: 'reply', label: p.state === 'Disputed' ? 'Merchant replies by (else you are refunded)' : "Merchant's reply window closed", at: reply, done: p.state !== 'Disputed', due: p.state === 'Disputed' })
  }
  if (p.state === 'Refunded') steps.push({ key: 'refunded', label: 'Refunded to you', at: Math.max(now, p.contestedAt || p.disputedAt), done: true, due: false })
  return steps
}

export function evidenceHash(text: string): Hex {
  return keccak256(toHex(text))
}

/** Approve (if needed) and pay `merchant` with protection. Returns the payment id from the Paid event. */
export async function payProtected(pub: PublicClient, wallet: WalletClient, protect: Address, args: { merchant: Address; token: Address; amount: bigint; ref: Hex }): Promise<{ id: Hex; tx: Hex }> {
  const account = wallet.account!
  const allowance = (await pub.readContract({ address: args.token, abi: erc20Abi, functionName: 'allowance', args: [account.address, protect] })) as bigint
  if (allowance < args.amount) {
    const h = await wallet.writeContract({ address: args.token, abi: erc20Abi, functionName: 'approve', args: [protect, args.amount], account, chain: wallet.chain })
    const r = await pub.waitForTransactionReceipt({ hash: h })
    if (r.status !== 'success') throw new Error(`approve reverted: ${h}`)
  }
  const tx = await wallet.writeContract({ address: protect, abi: norenProtectAbi, functionName: 'pay', args: [args.merchant, args.token, args.amount, account.address, args.ref], account, chain: wallet.chain })
  const r = await pub.waitForTransactionReceipt({ hash: tx })
  if (r.status !== 'success') throw new Error(`protected payment reverted: ${tx}`)
  const logs = await pub.getContractEvents({ address: protect, abi: norenProtectAbi, eventName: 'Paid', fromBlock: r.blockNumber, toBlock: r.blockNumber })
  const ev = logs.find((l: any) => l.transactionHash === tx) as any
  if (!ev) throw new Error(`no Paid event in ${tx}`)
  return { id: ev.args.id as Hex, tx }
}

export async function openDispute(pub: PublicClient, wallet: WalletClient, protect: Address, id: Hex, reason: number, evidence: string): Promise<Hex> {
  const tx = await wallet.writeContract({ address: protect, abi: norenProtectAbi, functionName: 'openDispute', args: [id, reason, evidenceHash(evidence)], account: wallet.account!, chain: wallet.chain })
  const r = await pub.waitForTransactionReceipt({ hash: tx })
  if (r.status !== 'success') throw new Error(`dispute reverted: ${tx}`)
  return tx
}

/** Anyone can settle a dispute the merchant or the arbiter left unanswered. */
export async function resolveByDefault(pub: PublicClient, wallet: WalletClient, protect: Address, id: Hex): Promise<Hex> {
  const tx = await wallet.writeContract({ address: protect, abi: norenProtectAbi, functionName: 'resolveByDefault', args: [id], account: wallet.account!, chain: wallet.chain })
  const r = await pub.waitForTransactionReceipt({ hash: tx })
  if (r.status !== 'success') throw new Error(`settle reverted: ${tx}`)
  return tx
}
