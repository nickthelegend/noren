# Security pass: Base contracts (Nov 24 2026)

Scope: the contracts added for Base:
- **NorenProtect**: buyer protection.
- **NorenGifts**: time-lock, market-lock, group stocking and Secret Santa.
- **NorenUmaArbiter**: the UMA OOv3 adapter.

Each was reviewed for reentrancy, access control, dispute griefing and value extraction. Every finding has a fork test
on Base mainnet state (`FORK_BLOCK=60036126 sh packages/stocks/scripts/test-fork.sh`). The contracts that came from the
ETHGlobal build are covered in [ethglobal/SECURITY.md](ethglobal/SECURITY.md).

This is a self-review, not an audit. The contracts are unaudited.

## Findings and fixes

| # | Finding | Severity | Fix | Test |
|---|---|---|---|---|
| P1 | A merchant could publish "100 of 100 credits used" on any payment. That made every claim 0, and `openDispute` reverted, so a buyer who got nothing couldn't dispute at all. | High | Usage now only limits a dispute about unused prepaid credits (reason 2). Any other reason claims the whole payment, and the arbiter judges the usage report. The apps show the claim for the chosen reason. | `test_Attack_UsageCannotBlockANotDeliveredDispute` |
| P2 | Anyone could pad a merchant's public record (payments, disputes, losses by default) with dust payments, for gas alone. | Medium | `setMinimum(token, amount)`: a merchant's smallest protected payment per token. `pay` below it reverts, and the minimum binds only the merchant that set it. | `test_Attack_DustPaymentsCannotPadTheRecord` |
| P3 | Reentrancy through a token's transfer hook, where a protected payment or a gift can be in any ERC-20. | Checked | Every function that moves value is `nonReentrant`, and state changes before transfers. A hostile token re-entering `release`, `withdrawBond` (from a refund) or `NorenGifts.open` reverts, and the same calls succeed without the hook. | `test_Attack_ReentrantTokenCannotReenter`, `test_Attack_HostileTokenGiftCannotReenter` |
| P4 | Access control. | Checked | Only the merchant publishes usage, contests or refunds. Only the buyer disputes. Only the payment's arbiter (fixed at payment time) rules. A minimum binds only the merchant that set it. | `test_Attack_AccessControl`, `test_Attack_Griefing`, `test_Attack_MerchantSwapsArbiterAfterPayment` |
| G1 | The web app opened a stock gift as USDC with `minUsdcOut = 0`. The phone app already passed a floor. | Low | The web app now passes the Chainlink value less 3%, like the phone. | `test_OpenAsUsdcEnforcesTheFloor` |
| U1 | The UMA adapter was deployed with 2 h liveness, so a merchant-side assertion ("refund 0") could settle before the buyer noticed it. | Medium | `Deploy.s.sol` uses 24 h liveness, still inside the 72 h ruling window. A disputed assertion goes to UMA's vote, and NorenProtect refunds the buyer if no ruling lands in time. | `test_DisputedUmaAssertionFallsBackToTheTimeoutRefund` |

## Accepted risks (documented, not fixed)

- **A merchant names its own arbiter.**
  - It could name an address it controls.
  - The arbiter is fixed per payment and shown before paying. A merchant that always wins shows it in its public
    record ("won").
  - UMA's oracle is offered as a neutral arbiter.
- **Secret Santa draw timing.**
  - The organiser commits the seed at creation, and the draw mixes it with the hash of the block the draw lands in.
  - The organiser chooses when to draw, so they could try a few blocks to steer who gifts whom.
  - The outcome moves no value: every member pays or receives the same budget.
- **Penalties are capped by free bond.** A merchant in escrow mode with no free bond pays no penalty. It still refunds
  the claim, and the loss is counted in its record.
- **Market-lock and stocking buys** use Noren's Aqua makers at the Chainlink price.
  - A stale or paused feed never opens a market-lock gift.
  - A stocking whose buy fails delivers USDC instead.
