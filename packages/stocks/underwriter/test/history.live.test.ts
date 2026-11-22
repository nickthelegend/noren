import { it, expect } from 'vitest'
import { readWalletHistory } from '../src/history.js'
it('reads a real Base mainnet stock holder\'s history', async () => {
  const h = await readWalletHistory('0x51C72848c68a965f66FA7a88855F9f7784502a7F') // a real holder of all eight Coinbase stocks
  expect(h.txCount.status).toBe('available')
  expect(h.txCount.count).toBeGreaterThanOrEqual(0)
  expect(h.holdings.status, h.holdings.note).toBe('available')
  expect(h.holdings.stockValueUsd8).toBeGreaterThan(100_000n * 100_000_000n)
}, 120000)
