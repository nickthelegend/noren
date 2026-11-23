// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from 'forge-std/Test.sol';
import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {NorenProtect} from '../src/NorenProtect.sol';
import {BaseMainnet as BM} from '../script/BaseMainnet.sol';

/// @notice NorenProtect on a fork of Base mainnet (base-anvil): real USDC and a real Coinbase tokenized stock
/// (NVDAc, a B20 precompile), balances moved from real holders. Buyer protection in days, not months.
contract NorenProtectTest is Test {
  NorenProtect internal protect;
  IERC20 internal usdc = IERC20(BM.USDC);
  IERC20 internal nvda = IERC20(BM.NVDA);

  address internal merchant = makeAddr('merchant');
  address internal buyer = makeAddr('buyer');
  address internal arbiter = makeAddr('arbiter');
  address internal stranger = makeAddr('stranger');

  uint64 internal constant WINDOW = 7 days;
  uint128 internal constant PRICE = 120e6; // 120 USDC: a year of an AI video app's credits
  bytes32 internal constant EVIDENCE = keccak256('no video was delivered; screenshots + order email');

  function setUp() public {
    require(block.chainid == 8453, 'run on a Base mainnet fork (sh scripts/test-fork.sh)');
    protect = new NorenProtect();
    vm.prank(merchant);
    protect.setTerms(arbiter, WINDOW, 1_000, false); // 10% penalty on lost disputes
    _fund(BM.USDC, buyer, 1_000e6);
    _fund(BM.USDC, merchant, 1_000e6);
    vm.prank(buyer);
    usdc.approve(address(protect), type(uint256).max);
    vm.prank(merchant);
    usdc.approve(address(protect), type(uint256).max);
  }

  function _fund(address token, address to, uint256 amount) internal {
    vm.prank(BM.holderOf(token));
    IERC20(token).transfer(to, amount);
  }

  function _pay() internal returns (bytes32 id) {
    vm.prank(buyer);
    id = protect.pay(merchant, BM.USDC, PRICE, buyer, keccak256('order-1'));
  }

  function _dispute(bytes32 id) internal {
    vm.prank(buyer);
    protect.openDispute(id, 1, EVIDENCE);
  }

  function _stake(uint256 amount) internal {
    vm.prank(merchant);
    protect.stakeBond(BM.USDC, amount);
  }

  // ---------------------------------------------------------------- the normal path

  function test_EscrowReleasesToMerchantAfterTheWindow() public {
    bytes32 id = _pay();
    assertEq(usdc.balanceOf(address(protect)), PRICE, 'held in escrow');
    vm.expectRevert(NorenProtect.WindowOpen.selector);
    protect.release(id);
    vm.warp(block.timestamp + WINDOW);
    uint256 before = usdc.balanceOf(merchant);
    vm.prank(stranger);
    protect.release(id);
    assertEq(usdc.balanceOf(merchant) - before, PRICE);
    assertEq(uint8(protect.payment(id).state), uint8(NorenProtect.State.Released));
    (uint64 payments,,,,,,) = protect.record(merchant);
    assertEq(payments, 1);
  }

  function test_MerchantRefundsWithinFortyEightHours() public {
    bytes32 id = _pay();
    _dispute(id);
    uint256 before = usdc.balanceOf(buyer);
    vm.warp(block.timestamp + 47 hours);
    vm.prank(merchant);
    protect.refund(id);
    assertEq(usdc.balanceOf(buyer) - before, PRICE, 'full refund, no penalty');
    (, uint64 disputes, uint64 refunded,,,,) = protect.record(merchant);
    assertEq(disputes, 1);
    assertEq(refunded, 1);
  }

  function test_SilentMerchantLosesByDefaultAndIsSlashed() public {
    _stake(100e6);
    bytes32 id = _pay();
    _dispute(id);
    vm.expectRevert(NorenProtect.TooEarly.selector);
    protect.resolveByDefault(id);
    vm.warp(block.timestamp + 48 hours + 1);
    uint256 before = usdc.balanceOf(buyer);
    vm.prank(stranger);
    protect.resolveByDefault(id);
    assertEq(usdc.balanceOf(buyer) - before, PRICE + 12e6, 'refund + 10% slashed from the bond');
    assertEq(protect.bond(merchant, BM.USDC), 88e6);
    assertEq(protect.slashed(merchant, BM.USDC), 12e6);
    (,,, uint64 lostByDefault,,,) = protect.record(merchant);
    assertEq(lostByDefault, 1);
  }

  function test_ArbiterSplitsAContestedDispute() public {
    _stake(100e6);
    bytes32 id = _pay();
    _dispute(id);
    vm.prank(merchant);
    protect.contest(id, keccak256('videos were delivered: render logs'));
    uint256 b0 = usdc.balanceOf(buyer);
    uint256 m0 = usdc.balanceOf(merchant);
    vm.warp(block.timestamp + 71 hours);
    vm.prank(arbiter);
    protect.rule(id, 60e6);
    assertEq(usdc.balanceOf(buyer) - b0, 60e6 + 6e6, 'half refunded + 10% of it slashed');
    assertEq(usdc.balanceOf(merchant) - m0, 60e6, 'merchant keeps the rest');
    (,,,, uint64 lostByRuling,,) = protect.record(merchant);
    assertEq(lostByRuling, 1);
  }

  function test_ArbiterSidesWithMerchant() public {
    bytes32 id = _pay();
    _dispute(id);
    vm.prank(merchant);
    protect.contest(id, bytes32(0));
    uint256 m0 = usdc.balanceOf(merchant);
    vm.prank(arbiter);
    protect.rule(id, 0);
    assertEq(usdc.balanceOf(merchant) - m0, PRICE);
    (,,,,, uint64 won,) = protect.record(merchant);
    assertEq(won, 1);
  }

  function test_SilentArbiterRefundsBuyerWithoutPenalty() public {
    _stake(100e6);
    bytes32 id = _pay();
    _dispute(id);
    vm.prank(merchant);
    protect.contest(id, bytes32(0));
    vm.warp(block.timestamp + 72 hours + 1);
    uint256 before = usdc.balanceOf(buyer);
    protect.resolveByDefault(id);
    assertEq(usdc.balanceOf(buyer) - before, PRICE, 'no penalty for the arbiter missing its deadline');
    assertEq(protect.bond(merchant, BM.USDC), 100e6);
    (,,,,,, uint64 timeouts) = protect.record(merchant);
    assertEq(timeouts, 1);
  }

  /// @notice The worst case for the buyer once a dispute is open: 48 h + 72 h = 5 days, not ~100 days.
  function test_WorstCaseIsFiveDaysAfterTheDispute() public {
    bytes32 id = _pay();
    _dispute(id);
    uint256 opened = protect.payment(id).disputedAt; // via-ir re-reads block.timestamp after vm.warp, so use the stored time
    vm.warp(opened + 48 hours);
    vm.prank(merchant);
    protect.contest(id, bytes32(0));
    assertEq(protect.deadline(id), opened + 48 hours + 72 hours);
    vm.warp(protect.deadline(id) + 1);
    protect.resolveByDefault(id);
    assertLe(block.timestamp - opened, 5 days + 1);
    assertEq(uint8(protect.payment(id).state), uint8(NorenProtect.State.Refunded));
  }

  // ---------------------------------------------------------------- bond mode: paid instantly, refund bond locked

  function test_BondModePaysMerchantInstantlyAndRefundsFromBond() public {
    vm.prank(merchant);
    protect.setTerms(arbiter, WINDOW, 1_000, true);
    _stake(500e6);
    uint256 m0 = usdc.balanceOf(merchant);
    bytes32 id = _pay();
    assertEq(usdc.balanceOf(merchant) - m0, PRICE, 'paid in the same transaction');
    assertTrue(protect.payment(id).bonded);
    assertEq(protect.bondLocked(merchant, BM.USDC), PRICE);
    vm.prank(merchant);
    vm.expectRevert(NorenProtect.BondLocked.selector);
    protect.withdrawBond(BM.USDC, 500e6);
    _dispute(id);
    vm.warp(block.timestamp + 48 hours + 1);
    uint256 b0 = usdc.balanceOf(buyer);
    protect.resolveByDefault(id);
    assertEq(usdc.balanceOf(buyer) - b0, PRICE + 12e6);
    assertEq(protect.bond(merchant, BM.USDC), 500e6 - PRICE - 12e6);
    assertEq(protect.bondLocked(merchant, BM.USDC), 0);
  }

  function test_BondModeReleaseUnlocksTheBond() public {
    vm.prank(merchant);
    protect.setTerms(arbiter, WINDOW, 0, true);
    _stake(500e6);
    bytes32 id = _pay();
    vm.warp(block.timestamp + WINDOW);
    protect.release(id);
    assertEq(protect.bondLocked(merchant, BM.USDC), 0);
    vm.prank(merchant);
    protect.withdrawBond(BM.USDC, 500e6);
    assertEq(protect.bond(merchant, BM.USDC), 0);
  }

  function test_BondModeWithTooLittleBondFallsBackToEscrow() public {
    vm.prank(merchant);
    protect.setTerms(arbiter, WINDOW, 0, true);
    _stake(50e6);
    bytes32 id = _pay();
    assertFalse(protect.payment(id).bonded);
    assertEq(usdc.balanceOf(address(protect)), 50e6 + PRICE);
  }

  // ---------------------------------------------------------------- prepaid credits

  function test_PrepaidCreditsRefundOnlyTheUnusedShare() public {
    bytes32 id = _pay();
    vm.prank(merchant);
    protect.publishUsage(id, 30, 100, keccak256('30 of 100 credits: render receipts'));
    _dispute(id);
    assertEq(protect.payment(id).claim, 84e6, '70% unused');
    uint256 b0 = usdc.balanceOf(buyer);
    uint256 m0 = usdc.balanceOf(merchant);
    vm.prank(merchant);
    protect.refund(id);
    assertEq(usdc.balanceOf(buyer) - b0, 84e6);
    assertEq(usdc.balanceOf(merchant) - m0, 36e6, 'the used credits are the merchant\'s');
  }

  function test_UsageCannotShrinkOrChangeTotalOrMoveAfterADispute() public {
    bytes32 id = _pay();
    vm.startPrank(merchant);
    protect.publishUsage(id, 30, 100, bytes32(0));
    vm.expectRevert(NorenProtect.BadUsage.selector);
    protect.publishUsage(id, 20, 100, bytes32(0));
    vm.expectRevert(NorenProtect.BadUsage.selector);
    protect.publishUsage(id, 30, 200, bytes32(0));
    vm.expectRevert(NorenProtect.BadUsage.selector);
    protect.publishUsage(id, 101, 100, bytes32(0));
    vm.stopPrank();
    _dispute(id);
    vm.prank(merchant);
    vm.expectRevert(abi.encodeWithSelector(NorenProtect.WrongState.selector, NorenProtect.State.Disputed));
    protect.publishUsage(id, 99, 100, bytes32(0));
  }

  // ---------------------------------------------------------------- a Coinbase tokenized stock

  function test_ProtectedStockPaymentRefundsTheStock() public {
    _fund(BM.NVDA, buyer, 2e8);
    vm.startPrank(buyer);
    nvda.approve(address(protect), type(uint256).max);
    bytes32 id = protect.pay(merchant, BM.NVDA, 1e8, buyer, keccak256('order-nvda'));
    assertEq(nvda.balanceOf(address(protect)), 1e8, '1 NVDAc in escrow');
    protect.openDispute(id, 2, EVIDENCE);
    vm.stopPrank();
    vm.prank(merchant);
    protect.refund(id);
    assertEq(nvda.balanceOf(buyer), 2e8, 'the stock came back');
  }

  // ---------------------------------------------------------------- attacks

  function test_Attack_RefundAfterRelease() public {
    bytes32 id = _pay();
    vm.warp(block.timestamp + WINDOW);
    protect.release(id);
    vm.prank(buyer);
    vm.expectRevert(abi.encodeWithSelector(NorenProtect.WrongState.selector, NorenProtect.State.Released));
    protect.openDispute(id, 1, EVIDENCE);
    vm.prank(merchant);
    vm.expectRevert(abi.encodeWithSelector(NorenProtect.WrongState.selector, NorenProtect.State.Released));
    protect.refund(id);
    vm.expectRevert(abi.encodeWithSelector(NorenProtect.WrongState.selector, NorenProtect.State.Released));
    protect.release(id);
  }

  function test_Attack_DoubleRefund() public {
    bytes32 id = _pay();
    _dispute(id);
    vm.prank(merchant);
    protect.refund(id);
    vm.prank(merchant);
    vm.expectRevert(abi.encodeWithSelector(NorenProtect.WrongState.selector, NorenProtect.State.Refunded));
    protect.refund(id);
    vm.warp(block.timestamp + 48 hours + 1);
    vm.expectRevert(abi.encodeWithSelector(NorenProtect.WrongState.selector, NorenProtect.State.Refunded));
    protect.resolveByDefault(id);
    vm.prank(buyer);
    vm.expectRevert(abi.encodeWithSelector(NorenProtect.WrongState.selector, NorenProtect.State.Refunded));
    protect.openDispute(id, 1, EVIDENCE);
    assertEq(usdc.balanceOf(address(protect)), 0, 'nothing left to take twice');
  }

  function test_Attack_LateMerchant() public {
    bytes32 id = _pay();
    _dispute(id);
    vm.warp(block.timestamp + 48 hours + 1);
    vm.startPrank(merchant);
    vm.expectRevert(NorenProtect.TooLate.selector);
    protect.contest(id, bytes32(0));
    vm.expectRevert(NorenProtect.TooLate.selector);
    protect.refund(id);
    vm.stopPrank();
    protect.resolveByDefault(id);
    assertEq(uint8(protect.payment(id).state), uint8(NorenProtect.State.Refunded));
  }

  function test_Attack_LateArbiter() public {
    bytes32 id = _pay();
    _dispute(id);
    vm.prank(merchant);
    protect.contest(id, bytes32(0));
    vm.warp(block.timestamp + 72 hours + 1);
    vm.prank(arbiter);
    vm.expectRevert(NorenProtect.TooLate.selector);
    protect.rule(id, 0);
    protect.resolveByDefault(id);
    assertEq(uint8(protect.payment(id).state), uint8(NorenProtect.State.Refunded));
  }

  function test_Attack_Griefing() public {
    bytes32 id = _pay();
    // only the buyer can dispute, once, inside the window
    vm.prank(stranger);
    vm.expectRevert(NorenProtect.NotBuyer.selector);
    protect.openDispute(id, 1, EVIDENCE);
    // nobody can rule before a contest, and only the payment's arbiter can rule
    vm.prank(arbiter);
    vm.expectRevert(abi.encodeWithSelector(NorenProtect.WrongState.selector, NorenProtect.State.Held));
    protect.rule(id, PRICE);
    _dispute(id);
    vm.prank(buyer);
    vm.expectRevert(abi.encodeWithSelector(NorenProtect.WrongState.selector, NorenProtect.State.Disputed));
    protect.openDispute(id, 1, EVIDENCE);
    vm.prank(merchant);
    protect.contest(id, bytes32(0));
    vm.prank(stranger);
    vm.expectRevert(NorenProtect.NotArbiter.selector);
    protect.rule(id, PRICE);
    vm.prank(merchant);
    vm.expectRevert(NorenProtect.NotArbiter.selector);
    protect.rule(id, 0);
    vm.prank(arbiter);
    vm.expectRevert(NorenProtect.BadAmount.selector);
    protect.rule(id, PRICE + 1);
    // a stranger can't refund or contest for the merchant, or settle early
    vm.prank(stranger);
    vm.expectRevert(NorenProtect.NotMerchant.selector);
    protect.refund(id);
    vm.expectRevert(NorenProtect.TooEarly.selector);
    protect.resolveByDefault(id);
  }

  function test_Attack_DisputeAfterTheWindow() public {
    bytes32 id = _pay();
    vm.warp(block.timestamp + WINDOW);
    vm.prank(buyer);
    vm.expectRevert(NorenProtect.WindowClosed.selector);
    protect.openDispute(id, 1, EVIDENCE);
  }

  function test_Attack_MerchantSwapsArbiterAfterPayment() public {
    bytes32 id = _pay();
    vm.prank(merchant);
    protect.setTerms(stranger, WINDOW, 0, false);
    _dispute(id);
    vm.prank(merchant);
    protect.contest(id, bytes32(0));
    vm.prank(stranger);
    vm.expectRevert(NorenProtect.NotArbiter.selector);
    protect.rule(id, 0);
    vm.prank(arbiter);
    protect.rule(id, PRICE);
  }

  function test_Attack_MerchantCannotWithdrawBondItIsAboutToLose() public {
    vm.prank(merchant);
    protect.setTerms(arbiter, WINDOW, 1_000, true);
    _stake(PRICE);
    bytes32 id = _pay();
    _dispute(id);
    vm.prank(merchant);
    vm.expectRevert(NorenProtect.BondLocked.selector);
    protect.withdrawBond(BM.USDC, 1);
    vm.warp(block.timestamp + 48 hours + 1);
    uint256 b0 = usdc.balanceOf(buyer);
    protect.resolveByDefault(id);
    assertEq(usdc.balanceOf(buyer) - b0, PRICE, 'refund from the locked bond; no free bond left for a penalty');
  }

  function test_BadTermsAndNoTerms() public {
    vm.startPrank(merchant);
    vm.expectRevert(NorenProtect.BadTerms.selector);
    protect.setTerms(address(0), WINDOW, 0, false);
    vm.expectRevert(NorenProtect.BadTerms.selector);
    protect.setTerms(merchant, WINDOW, 0, false);
    vm.expectRevert(NorenProtect.BadTerms.selector);
    protect.setTerms(arbiter, 30 minutes, 0, false);
    vm.expectRevert(NorenProtect.BadTerms.selector);
    protect.setTerms(arbiter, 31 days, 0, false);
    vm.expectRevert(NorenProtect.BadTerms.selector);
    protect.setTerms(arbiter, WINDOW, 5_001, false);
    vm.stopPrank();
    vm.prank(buyer);
    vm.expectRevert(NorenProtect.NoTerms.selector);
    protect.pay(stranger, BM.USDC, PRICE, buyer, bytes32(0));
  }
}
