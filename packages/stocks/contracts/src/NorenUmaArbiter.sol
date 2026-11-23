// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {SafeERC20} from '@oz/token/ERC20/utils/SafeERC20.sol';
import {NorenProtect} from './NorenProtect.sol';

/// @notice UMA Optimistic Oracle V3 (Base: 0x2aBf1Bd76655de80eDB3086114315Eec75AF500c).
interface IOptimisticOracleV3 {
  function assertTruth(
    bytes memory claim,
    address asserter,
    address callbackRecipient,
    address escalationManager,
    uint64 liveness,
    IERC20 currency,
    uint256 bond,
    bytes32 identifier,
    bytes32 domainId
  ) external returns (bytes32 assertionId);
  function defaultIdentifier() external view returns (bytes32);
  function getMinimumBond(address currency) external view returns (uint256);
  function settleAssertion(bytes32 assertionId) external;
}

/// @title NorenUmaArbiter
/// @notice A merchant can name this contract as its NorenProtect arbiter. Once the merchant contests a dispute, anyone
/// (usually the buyer) asserts on UMA's Optimistic Oracle V3 what the refund should be, posting UMA's bond. If nobody
/// disputes the assertion during its liveness, it settles true and this contract rules that refund on NorenProtect. A
/// disputed assertion goes to UMA's DVM vote; whatever happens there, NorenProtect still refunds the buyer if no ruling
/// lands within its 72 h arbiter window. No owner and no keys: it only ever rules what a settled UMA assertion says.
contract NorenUmaArbiter {
  using SafeERC20 for IERC20;

  NorenProtect public immutable protect;
  IOptimisticOracleV3 public immutable oo;
  IERC20 public immutable currency;
  uint64 public immutable liveness;
  /// @dev UMA price identifier the assertion uses. On Base the whitelist supports ASSERT_TRUTH2, not the oracle's
  /// default ASSERT_TRUTH (checked against the IdentifierWhitelist on 2026-11-23).
  bytes32 public immutable identifier;

  struct Request {
    bytes32 paymentId;
    uint128 refund;
    bool resolved;
  }

  mapping(bytes32 assertionId => Request) public requests;

  event RulingAsserted(bytes32 indexed paymentId, bytes32 indexed assertionId, address indexed asserter, uint256 refund, uint256 bond);
  event RulingResolved(bytes32 indexed paymentId, bytes32 indexed assertionId, bool truthful, uint256 refund);
  event RulingDisputed(bytes32 indexed paymentId, bytes32 indexed assertionId);

  error NotOracle();
  error NotThisArbiter();
  error NotContested();
  error BadRefund();

  constructor(NorenProtect protect_, IOptimisticOracleV3 oo_, IERC20 currency_, uint64 liveness_, bytes32 identifier_) {
    protect = protect_;
    identifier = identifier_;
    oo = oo_;
    currency = currency_;
    liveness = liveness_;
  }

  /// @notice UMA's minimum bond for this currency, which the asserter posts (it comes back if the assertion holds).
  function bond() public view returns (uint256) {
    return oo.getMinimumBond(address(currency));
  }

  /// @notice Asserts on UMA that `refund` (0 = the merchant was right) is the fair outcome of a contested dispute.
  function assertRuling(bytes32 paymentId, uint128 refund, bytes32 evidenceHash) external returns (bytes32 assertionId) {
    NorenProtect.Payment memory p = protect.payment(paymentId);
    if (p.arbiter != address(this)) revert NotThisArbiter();
    if (p.state != NorenProtect.State.Contested) revert NotContested();
    if (refund > p.claim) revert BadRefund();
    uint256 b = bond();
    currency.safeTransferFrom(msg.sender, address(this), b);
    currency.forceApprove(address(oo), b);
    bytes memory claim = abi.encodePacked(
      'Noren dispute ', _hex(paymentId), ' on Base (NorenProtect ', _hexAddr(address(protect)), '): the fair refund to the buyer is ',
      _dec(refund), ' units of ', _hexAddr(p.token), ' out of a claim of ', _dec(p.claim), '. Evidence hash ', _hex(evidenceHash), '.'
    );
    assertionId = oo.assertTruth(claim, msg.sender, address(this), address(0), liveness, currency, b, identifier, bytes32(0));
    requests[assertionId] = Request(paymentId, refund, false);
    emit RulingAsserted(paymentId, assertionId, msg.sender, refund, b);
  }

  /// @notice UMA calls this when an assertion settles. A true one becomes the ruling on NorenProtect.
  function assertionResolvedCallback(bytes32 assertionId, bool assertedTruthfully) external {
    if (msg.sender != address(oo)) revert NotOracle();
    Request storage r = requests[assertionId];
    if (r.paymentId == bytes32(0) || r.resolved) return;
    r.resolved = true;
    emit RulingResolved(r.paymentId, assertionId, assertedTruthfully, r.refund);
    if (!assertedTruthfully) return;
    // A ruling only lands while the dispute is still contested and inside the arbiter window; otherwise
    // NorenProtect already settled it (a second assertion won, or the 72 h timeout refunded the buyer).
    NorenProtect.Payment memory p = protect.payment(r.paymentId);
    if (p.state == NorenProtect.State.Contested && block.timestamp <= p.contestedAt + protect.RULE_WINDOW()) protect.rule(r.paymentId, r.refund);
  }

  /// @notice UMA calls this when an assertion is disputed (it then goes to the DVM).
  function assertionDisputedCallback(bytes32 assertionId) external {
    if (msg.sender != address(oo)) revert NotOracle();
    emit RulingDisputed(requests[assertionId].paymentId, assertionId);
  }

  function _hex(bytes32 v) internal pure returns (bytes memory out) {
    out = new bytes(66);
    out[0] = '0';
    out[1] = 'x';
    bytes16 h = '0123456789abcdef';
    for (uint256 i; i < 32; ++i) {
      out[2 + i * 2] = h[uint8(v[i]) >> 4];
      out[3 + i * 2] = h[uint8(v[i]) & 0x0f];
    }
  }

  function _hexAddr(address a) internal pure returns (bytes memory out) {
    bytes memory full = _hex(bytes32(uint256(uint160(a))));
    out = new bytes(42);
    out[0] = '0';
    out[1] = 'x';
    for (uint256 i; i < 40; ++i) out[2 + i] = full[26 + i];
  }

  function _dec(uint256 v) internal pure returns (bytes memory) {
    if (v == 0) return '0';
    uint256 n;
    for (uint256 t = v; t != 0; t /= 10) ++n;
    bytes memory out = new bytes(n);
    for (; v != 0; v /= 10) out[--n] = bytes1(uint8(48 + (v % 10)));
    return out;
  }
}
