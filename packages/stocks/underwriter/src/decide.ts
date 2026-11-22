// Picks the credit terms that get signed, from the wallet's on-chain history.
// 1. The deterministic score decides (scoreWallet: account age, activity, repayments, stock holdings and an
//    optional off-chain proof), and the decision says so.
// 2. History can only improve terms: a wallet holding Coinbase stocks on Base always gets at least the
//    collateral-only floor (tier 1, 150%, min(250 USDC, 50% of stock value)), because that line is fully secured.
// The ETHGlobal build also asked a sealed model on 0G Private Computer first; the Base edition runs on one chain
// and the deterministic score alone.
import type { WalletHistory } from './history.js'
import { collateralFloor, scoreWallet, type OffchainProof, type WalletScore } from './score.js'

export type Terms = { tier: number; limitUsdc: bigint; collateralRatioBps: number }

export type Decision = {
  /** Who set the terms. */
  source: 'deterministic-score' | 'collateral-floor' | 'refused'
  sign: boolean
  terms: Terms | null
  note: string
  score: WalletScore
}

export async function decideTerms(history: WalletHistory, extras: { offchain?: OffchainProof | null } = {}): Promise<Decision> {
  const score = scoreWallet(history, extras)
  const floor = collateralFloor(history)
  if (score.tier > 0) {
    const terms = { tier: score.tier, limitUsdc: score.limitUsdc, collateralRatioBps: score.collateralRatioBps }
    if (floor && floor.limitUsdc > terms.limitUsdc) terms.limitUsdc = floor.limitUsdc
    const basis = score.basis === 'collateral-floor' ? 'collateral-only floor' : 'deterministic score'
    return { source: score.basis === 'collateral-floor' ? 'collateral-floor' : 'deterministic-score', sign: true, terms, note: `terms from the ${basis}`, score }
  }
  if (floor) return { source: 'collateral-floor', sign: true, terms: floor, note: 'the stock collateral fully secures a tier-1 line', score }
  return { source: 'refused', sign: false, terms: null, note: 'declined: no history and no stock collateral to secure a line', score }
}
