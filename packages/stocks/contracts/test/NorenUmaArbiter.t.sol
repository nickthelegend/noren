// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from 'forge-std/Test.sol';
import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {NorenProtect} from '../src/NorenProtect.sol';
import {NorenUmaArbiter, IOptimisticOracleV3} from '../src/NorenUmaArbiter.sol';
import {BaseMainnet as BM} from '../script/BaseMainnet.sol';

interface IOOv3Dispute {
  function disputeAssertion(bytes32 assertionId, address disputer) external;
}

/// @notice UMA as a NorenProtect arbiter, end to end on a fork of Base mainnet: the real Optimistic Oracle V3 on Base
/// (0x2aBf…500c), real USDC as UMA's bond (whitelisted on Base, minimum bond read live), real NorenProtect escrow.
contract NorenUmaArbiterTest is Test {
  IOptimisticOracleV3 internal constant OO = IOptimisticOracleV3(0x2aBf1Bd76655de80eDB3086114315Eec75AF500c);
  IERC20 internal usdc = IERC20(BM.USDC);
  NorenProtect internal protect;
  NorenUmaArbiter internal uma;

  address internal merchant = makeAddr('merchant');
  address internal buyer = makeAddr('buyer');
  address internal disputer = makeAddr('umaDisputer');
  uint128 internal constant PRICE = 120e6;
  uint256 internal bondAmt;

  function setUp() public {
    require(block.chainid == 8453, 'run on a Base mainnet fork (sh scripts/test-fork.sh)');
    protect = new NorenProtect();
    uma = new NorenUmaArbiter(protect, OO, usdc, 2 hours, 'ASSERT_TRUTH2');
    bondAmt = uma.bond();
    vm.prank(merchant);
    protect.setTerms(address(uma), 7 days, 0, false);
    _fund(buyer, 1_000e6 + bondAmt);
    _fund(disputer, bondAmt);
    vm.startPrank(buyer);
    usdc.approve(address(protect), type(uint256).max);
    usdc.approve(address(uma), type(uint256).max);
    vm.stopPrank();
  }

  function _fund(address to, uint256 amount) internal {
    vm.prank(BM.holderOf(BM.USDC));
    usdc.transfer(to, amount);
  }

  function _contested() internal returns (bytes32 id) {
    vm.startPrank(buyer);
    id = protect.pay(merchant, BM.USDC, PRICE, buyer, keccak256('ai-video-credits'));
    protect.openDispute(id, 0, keccak256('no video delivered'));
    vm.stopPrank();
    vm.prank(merchant);
    protect.contest(id, keccak256('videos were delivered'));
  }

  function test_UndisputedUmaAssertionRulesTheRefund() public {
    assertGt(bondAmt, 0, 'UMA has a minimum USDC bond on Base');
    bytes32 id = _contested();
    uint256 b0 = usdc.balanceOf(buyer);
    vm.prank(buyer);
    bytes32 assertionId = uma.assertRuling(id, PRICE, keccak256('screenshots of an empty account'));
    assertEq(b0 - usdc.balanceOf(buyer), bondAmt, 'the asserter posts UMA\'s bond');
    uint256 contestedAt = protect.payment(id).contestedAt;
    vm.warp(contestedAt + 2 hours + 1); // UMA's liveness passes with nobody disputing
    OO.settleAssertion(assertionId);
    assertEq(uint8(protect.payment(id).state), uint8(NorenProtect.State.Refunded), 'UMA settled true -> the adapter ruled');
    assertEq(usdc.balanceOf(buyer), b0 + PRICE, 'refund + the bond back');
    (,, bool resolved) = uma.requests(assertionId);
    assertTrue(resolved);
    (,,,, uint64 lostByRuling,,) = protect.record(merchant);
    assertEq(lostByRuling, 1);
  }

  function test_UmaCanSideWithTheMerchant() public {
    bytes32 id = _contested();
    uint256 m0 = usdc.balanceOf(merchant);
    _fund(merchant, bondAmt);
    vm.startPrank(merchant);
    usdc.approve(address(uma), bondAmt);
    bytes32 assertionId = uma.assertRuling(id, 0, keccak256('render logs show 40 videos delivered'));
    vm.stopPrank();
    vm.warp(protect.payment(id).contestedAt + 2 hours + 1);
    OO.settleAssertion(assertionId);
    assertEq(uint8(protect.payment(id).state), uint8(NorenProtect.State.Released));
    assertEq(usdc.balanceOf(merchant) - m0, PRICE + bondAmt, 'paid, and the bond back');
  }

  function test_DisputedUmaAssertionFallsBackToTheTimeoutRefund() public {
    bytes32 id = _contested();
    vm.prank(buyer);
    bytes32 assertionId = uma.assertRuling(id, PRICE, bytes32(0));
    vm.startPrank(disputer);
    usdc.approve(address(OO), bondAmt);
    IOOv3Dispute(address(OO)).disputeAssertion(assertionId, disputer); // goes to UMA's DVM vote (not runnable on a fork)
    vm.stopPrank();
    uint256 contestedAt = protect.payment(id).contestedAt;
    vm.warp(contestedAt + 72 hours + 1);
    uint256 b0 = usdc.balanceOf(buyer);
    protect.resolveByDefault(id); // no ruling inside the arbiter window: the buyer is refunded anyway
    assertEq(usdc.balanceOf(buyer) - b0, PRICE);
  }

  function test_UmaAdapterGuards() public {
    vm.startPrank(buyer);
    bytes32 id = protect.pay(merchant, BM.USDC, PRICE, buyer, bytes32(0));
    vm.expectRevert(NorenUmaArbiter.NotContested.selector);
    uma.assertRuling(id, PRICE, bytes32(0)); // not even disputed yet
    protect.openDispute(id, 0, bytes32(0));
    vm.stopPrank();
    vm.prank(merchant);
    protect.contest(id, bytes32(0));
    vm.prank(buyer);
    vm.expectRevert(NorenUmaArbiter.BadRefund.selector);
    uma.assertRuling(id, PRICE + 1, bytes32(0));
    vm.expectRevert(NorenUmaArbiter.NotOracle.selector);
    uma.assertionResolvedCallback(bytes32(uint256(1)), true);
    // a payment whose arbiter is someone else
    address other = makeAddr('otherMerchant');
    vm.prank(other);
    protect.setTerms(makeAddr('person'), 7 days, 0, false);
    vm.startPrank(buyer);
    bytes32 id2 = protect.pay(other, BM.USDC, PRICE, buyer, bytes32(0));
    vm.expectRevert(NorenUmaArbiter.NotThisArbiter.selector);
    uma.assertRuling(id2, PRICE, bytes32(0));
    vm.stopPrank();
  }
}
