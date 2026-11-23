// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {SafeERC20} from '@oz/token/ERC20/utils/SafeERC20.sol';
import {ReentrancyGuard} from '@oz/utils/ReentrancyGuard.sol';

/// @title NorenProtect
/// @notice Buyer protection for Noren payments on Base: refunds and merchant violations settle in days, not months.
///
/// A protected payment (USDC or a Coinbase tokenized stock, any ERC-20) either
///   - waits in escrow until the merchant's dispute window ends (escrow mode), or
///   - goes to the merchant at once while the same amount of the merchant's staked bond is locked (bond mode).
/// Inside the window the buyer can open one dispute (an evidence hash and a reason code). Then:
///   - the merchant has 48 h to refund or contest; silence refunds the buyer (default judgment);
///   - a contested dispute goes to the merchant's named arbiter, who has 72 h to rule; silence refunds the buyer.
/// Prepaid credits: the merchant publishes usage (used of total units, a receipt hash) before a dispute; the buyer's
/// claim is then the unused share only. A merchant that loses a dispute pays the refund plus a penalty slashed from
/// its free bond, and every outcome is counted in its public record.
/// The arbiter is an address the merchant names (a person, a multisig, or an adapter contract); Noren itself never
/// holds a key over the funds.
contract NorenProtect is ReentrancyGuard {
  using SafeERC20 for IERC20;

  uint64 public constant RESPOND_WINDOW = 48 hours;
  uint64 public constant RULE_WINDOW = 72 hours;
  uint64 public constant MIN_WINDOW = 1 hours;
  uint64 public constant MAX_WINDOW = 30 days;
  uint16 public constant MAX_PENALTY_BPS = 5_000;
  uint256 internal constant BPS = 10_000;
  /// @notice Dispute reason codes the apps use: 0 not delivered, 1 not as described, 2 unused prepaid credits,
  /// 3 charged twice, 4 other. Only reason 2 is about usage, so only it is limited to the unused share.
  uint8 public constant REASON_UNUSED_CREDITS = 2;

  enum State { None, Held, Disputed, Contested, Released, Refunded }

  struct Terms {
    address arbiter;
    uint64 window;
    uint16 penaltyBps;
    bool bondMode;
  }

  struct Payment {
    address buyer;
    address merchant;
    address token;
    address arbiter;
    uint128 amount;
    uint128 claim;
    uint64 paidAt;
    uint64 windowEnd;
    uint64 disputedAt;
    uint64 contestedAt;
    uint32 usedUnits;
    uint32 totalUnits;
    uint16 penaltyBps;
    bool bonded;
    State state;
    bytes32 ref;
  }

  struct Record {
    uint64 payments;
    uint64 disputes;
    uint64 refundedByMerchant;
    uint64 lostByDefault;
    uint64 lostByRuling;
    uint64 won;
    uint64 arbiterTimeouts;
  }

  mapping(address merchant => Terms) public terms;
  mapping(address merchant => mapping(address token => uint256)) public bond;
  mapping(address merchant => mapping(address token => uint256)) public bondLocked;
  mapping(address merchant => mapping(address token => uint256)) public slashed;
  mapping(address merchant => Record) public record;
  mapping(bytes32 id => Payment) internal _payments;
  /// @notice The smallest protected payment a merchant accepts per token (0 = any). Stops dust payments padding the
  /// merchant's public record with cheap disputes and defaults.
  mapping(address merchant => mapping(address token => uint256)) public minAmount;
  uint256 public nonce;

  event TermsSet(address indexed merchant, address arbiter, uint64 window, uint16 penaltyBps, bool bondMode);
  event MinimumSet(address indexed merchant, address indexed token, uint256 minAmount);
  event BondStaked(address indexed merchant, address indexed token, uint256 amount);
  event BondWithdrawn(address indexed merchant, address indexed token, uint256 amount);
  event Paid(bytes32 indexed id, address indexed merchant, address indexed buyer, address token, uint256 amount, bool bonded, uint64 windowEnd, bytes32 ref);
  event UsagePublished(bytes32 indexed id, uint32 usedUnits, uint32 totalUnits, bytes32 receiptHash);
  event Disputed(bytes32 indexed id, uint256 claim, uint8 reason, bytes32 evidenceHash);
  event Contested(bytes32 indexed id, bytes32 evidenceHash);
  event Ruled(bytes32 indexed id, uint256 refund);
  event Refunded(bytes32 indexed id, address indexed buyer, uint256 refund, uint256 penalty, uint8 how);
  event Released(bytes32 indexed id, address indexed merchant, uint256 amount);

  error NoTerms();
  error BadTerms();
  error BadAmount();
  error NotBuyer();
  error NotMerchant();
  error NotArbiter();
  error WrongState(State state);
  error WindowClosed();
  error WindowOpen();
  error TooLate();
  error TooEarly();
  error BondLocked();
  error BadUsage();

  /// @dev How a buyer was refunded (event field): 0 merchant refunded, 1 merchant silent, 2 arbiter ruled, 3 arbiter silent.
  uint8 internal constant BY_MERCHANT = 0;
  uint8 internal constant BY_DEFAULT = 1;
  uint8 internal constant BY_RULING = 2;
  uint8 internal constant BY_ARBITER_TIMEOUT = 3;

  // ---------------------------------------------------------------- merchant setup

  /// @notice The merchant's protection terms. They apply to payments made after the change.
  function setTerms(address arbiter, uint64 window, uint16 penaltyBps, bool bondMode) external {
    if (arbiter == address(0) || arbiter == msg.sender || window < MIN_WINDOW || window > MAX_WINDOW || penaltyBps > MAX_PENALTY_BPS) revert BadTerms();
    terms[msg.sender] = Terms(arbiter, window, penaltyBps, bondMode);
    emit TermsSet(msg.sender, arbiter, window, penaltyBps, bondMode);
  }

  /// @notice The smallest protected payment this merchant accepts in `token` (0 = any).
  function setMinimum(address token, uint256 amount) external {
    minAmount[msg.sender][token] = amount;
    emit MinimumSet(msg.sender, token, amount);
  }

  function stakeBond(address token, uint256 amount) external nonReentrant {
    if (amount == 0) revert BadAmount();
    uint256 before = IERC20(token).balanceOf(address(this));
    IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
    uint256 got = IERC20(token).balanceOf(address(this)) - before;
    bond[msg.sender][token] += got;
    emit BondStaked(msg.sender, token, got);
  }

  /// @notice Withdraws free bond; bond backing a payment still inside its window (or in a dispute) stays.
  function withdrawBond(address token, uint256 amount) external nonReentrant {
    if (amount == 0 || amount > freeBond(msg.sender, token)) revert BondLocked();
    bond[msg.sender][token] -= amount;
    IERC20(token).safeTransfer(msg.sender, amount);
    emit BondWithdrawn(msg.sender, token, amount);
  }

  function freeBond(address merchant, address token) public view returns (uint256) {
    return bond[merchant][token] - bondLocked[merchant][token];
  }

  // ---------------------------------------------------------------- paying

  /// @notice Pays `merchant` `amount` of `token` with protection for `buyer` (usually msg.sender; a payer such as a
  /// credit line can pay on the buyer's behalf). Returns the payment id.
  function pay(address merchant, address token, uint128 amount, address buyer, bytes32 ref) external nonReentrant returns (bytes32 id) {
    Terms memory t = terms[merchant];
    if (t.arbiter == address(0)) revert NoTerms();
    if (amount == 0 || amount < minAmount[merchant][token] || buyer == address(0) || buyer == merchant) revert BadAmount();
    id = keccak256(abi.encode(block.chainid, address(this), ++nonce));
    bool bonded = t.bondMode && freeBond(merchant, token) >= amount;
    uint64 end = uint64(block.timestamp) + t.window;
    _payments[id] = Payment({
      buyer: buyer, merchant: merchant, token: token, arbiter: t.arbiter, amount: amount, claim: 0,
      paidAt: uint64(block.timestamp), windowEnd: end, disputedAt: 0, contestedAt: 0, usedUnits: 0, totalUnits: 0,
      penaltyBps: t.penaltyBps, bonded: bonded, state: State.Held, ref: ref
    });
    record[merchant].payments++;
    if (bonded) {
      bondLocked[merchant][token] += amount;
      IERC20(token).safeTransferFrom(msg.sender, merchant, amount);
    } else {
      uint256 before = IERC20(token).balanceOf(address(this));
      IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
      if (IERC20(token).balanceOf(address(this)) - before != amount) revert BadAmount();
    }
    emit Paid(id, merchant, buyer, token, amount, bonded, end, ref);
  }

  /// @notice Prepaid credits: the merchant states how much of the payment was used, before any dispute. The total
  /// is fixed by the first report and usage can only grow.
  function publishUsage(bytes32 id, uint32 usedUnits, uint32 totalUnits, bytes32 receiptHash) external {
    Payment storage p = _payments[id];
    if (msg.sender != p.merchant) revert NotMerchant();
    if (p.state != State.Held) revert WrongState(p.state);
    if (block.timestamp >= p.windowEnd) revert WindowClosed();
    if (totalUnits == 0 || usedUnits > totalUnits || (p.totalUnits != 0 && (totalUnits != p.totalUnits || usedUnits < p.usedUnits))) revert BadUsage();
    p.usedUnits = usedUnits;
    p.totalUnits = totalUnits;
    emit UsagePublished(id, usedUnits, totalUnits, receiptHash);
  }

  // ---------------------------------------------------------------- disputes

  /// @notice The buyer disputes a payment inside its window. The claim is the whole payment; only a dispute about
  /// unused prepaid credits (reason 2) is limited to the unused share the merchant published. A merchant can't block a
  /// "not delivered" dispute by reporting everything as used: that report is exactly what the arbiter judges.
  function openDispute(bytes32 id, uint8 reason, bytes32 evidenceHash) external {
    Payment storage p = _payments[id];
    if (msg.sender != p.buyer) revert NotBuyer();
    if (p.state != State.Held) revert WrongState(p.state);
    if (block.timestamp >= p.windowEnd) revert WindowClosed();
    uint256 claim = p.totalUnits == 0 || reason != REASON_UNUSED_CREDITS ? p.amount : (uint256(p.amount) * (p.totalUnits - p.usedUnits)) / p.totalUnits;
    if (claim == 0) revert BadAmount();
    p.claim = uint128(claim);
    p.disputedAt = uint64(block.timestamp);
    p.state = State.Disputed;
    record[p.merchant].disputes++;
    emit Disputed(id, claim, reason, evidenceHash);
  }

  /// @notice The merchant refunds the claim within 48 h. No penalty: refunding quickly is the behaviour we want.
  function refund(bytes32 id) external nonReentrant {
    Payment storage p = _payments[id];
    if (msg.sender != p.merchant) revert NotMerchant();
    if (p.state != State.Disputed) revert WrongState(p.state);
    if (block.timestamp > p.disputedAt + RESPOND_WINDOW) revert TooLate();
    record[p.merchant].refundedByMerchant++;
    _payBuyer(id, p, p.claim, false, BY_MERCHANT);
  }

  /// @notice The merchant contests within 48 h; the payment's arbiter then has 72 h to rule.
  function contest(bytes32 id, bytes32 evidenceHash) external {
    Payment storage p = _payments[id];
    if (msg.sender != p.merchant) revert NotMerchant();
    if (p.state != State.Disputed) revert WrongState(p.state);
    if (block.timestamp > p.disputedAt + RESPOND_WINDOW) revert TooLate();
    p.state = State.Contested;
    p.contestedAt = uint64(block.timestamp);
    emit Contested(id, evidenceHash);
  }

  /// @notice The arbiter rules within 72 h of the contest: `refundAmount` (up to the claim) goes back to the buyer,
  /// 0 means the merchant wins and is paid.
  function rule(bytes32 id, uint128 refundAmount) external nonReentrant {
    Payment storage p = _payments[id];
    if (msg.sender != p.arbiter) revert NotArbiter();
    if (p.state != State.Contested) revert WrongState(p.state);
    if (block.timestamp > p.contestedAt + RULE_WINDOW) revert TooLate();
    if (refundAmount > p.claim) revert BadAmount();
    emit Ruled(id, refundAmount);
    if (refundAmount == 0) {
      record[p.merchant].won++;
      _release(id, p);
    } else {
      record[p.merchant].lostByRuling++;
      _payBuyer(id, p, refundAmount, true, BY_RULING);
    }
  }

  /// @notice Anyone can settle a dispute nobody answered in time: the merchant silent for 48 h, or the arbiter
  /// silent for 72 h after a contest. Either way the buyer is refunded the claim; a silent merchant also pays the
  /// penalty, a silent arbiter does not cost the merchant one.
  function resolveByDefault(bytes32 id) external nonReentrant {
    Payment storage p = _payments[id];
    if (p.state == State.Disputed) {
      if (block.timestamp <= p.disputedAt + RESPOND_WINDOW) revert TooEarly();
      record[p.merchant].lostByDefault++;
      _payBuyer(id, p, p.claim, true, BY_DEFAULT);
    } else if (p.state == State.Contested) {
      if (block.timestamp <= p.contestedAt + RULE_WINDOW) revert TooEarly();
      record[p.merchant].arbiterTimeouts++;
      _payBuyer(id, p, p.claim, false, BY_ARBITER_TIMEOUT);
    } else {
      revert WrongState(p.state);
    }
  }

  /// @notice After the window with no dispute, the escrow goes to the merchant (or its locked bond is freed).
  function release(bytes32 id) external nonReentrant {
    Payment storage p = _payments[id];
    if (p.state != State.Held) revert WrongState(p.state);
    if (block.timestamp < p.windowEnd) revert WindowOpen();
    _release(id, p);
  }

  // ---------------------------------------------------------------- views

  function payment(bytes32 id) external view returns (Payment memory) {
    return _payments[id];
  }

  /// @notice The deadline the payment is waiting on now (window end, merchant reply, arbiter ruling), 0 when final.
  function deadline(bytes32 id) external view returns (uint64) {
    Payment storage p = _payments[id];
    if (p.state == State.Held) return p.windowEnd;
    if (p.state == State.Disputed) return p.disputedAt + RESPOND_WINDOW;
    if (p.state == State.Contested) return p.contestedAt + RULE_WINDOW;
    return 0;
  }

  // ---------------------------------------------------------------- internals

  function _release(bytes32 id, Payment storage p) internal {
    p.state = State.Released;
    if (p.bonded) bondLocked[p.merchant][p.token] -= p.amount;
    else IERC20(p.token).safeTransfer(p.merchant, p.amount);
    emit Released(id, p.merchant, p.amount);
  }

  function _payBuyer(bytes32 id, Payment storage p, uint256 amount, bool penalize, uint8 how) internal {
    p.state = State.Refunded;
    address m = p.merchant;
    address token = p.token;
    if (p.bonded) {
      // the merchant already has the money: the refund comes out of the bond that was locked for it
      bondLocked[m][token] -= p.amount;
      bond[m][token] -= amount;
    } else if (p.amount > amount) {
      IERC20(token).safeTransfer(m, p.amount - amount);
    }
    uint256 penalty;
    if (penalize && p.penaltyBps > 0) {
      penalty = (amount * p.penaltyBps) / BPS;
      uint256 free = freeBond(m, token);
      if (penalty > free) penalty = free;
      if (penalty > 0) {
        bond[m][token] -= penalty;
        slashed[m][token] += penalty;
      }
    }
    IERC20(token).safeTransfer(p.buyer, amount + penalty);
    emit Refunded(id, p.buyer, amount, penalty, how);
  }
}
