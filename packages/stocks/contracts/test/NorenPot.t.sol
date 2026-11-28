// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Nivesh Gajengi
pragma solidity 0.8.28;

import {NorenPot, NorenPotFactory} from '../src/NorenPot.sol';
import {BaseMainnet as BM} from '../script/BaseMainnet.sol';
import {BaseFork} from './BaseFork.sol';

/// A trip pot on a Base mainnet fork, with real USDC: four friends, 2 of 4 approve big spends, anyone may spend up to
/// 20 USDC alone, and a proposal lives 3 days.
contract NorenPotTest is BaseFork {
  NorenPotFactory internal factory;
  NorenPot internal pot;
  address internal asha = makeAddr('asha');
  address internal ben = makeAddr('ben');
  address internal chen = makeAddr('chen');
  address internal dev = makeAddr('dev');
  address internal hotel = makeAddr('hotel');
  address internal stranger = makeAddr('stranger');

  function setUp() public override {
    super.setUp();
    factory = new NorenPotFactory(usdc);
    address[] memory m = new address[](4);
    (m[0], m[1], m[2], m[3]) = (asha, ben, chen, dev);
    vm.prank(asha);
    pot = factory.createPot('Goa trip', m, 2, 20e6, 3 days);
    for (uint256 i; i < 4; ++i) {
      _fund(BM.USDC, m[i], 1_000e6);
      vm.prank(m[i]);
      usdc.approve(address(pot), type(uint256).max);
    }
    _fund(BM.USDC, stranger, 1_000e6);
  }

  function _chip(address who, uint256 amount) internal {
    vm.prank(who);
    pot.chipIn(amount);
  }

  function test_rulesAreReadableOnChain() public view {
    NorenPot.Rules memory r = pot.rules();
    assertEq(r.approvalsNeeded, 2);
    assertEq(r.smallSpendLimit, 20e6);
    assertEq(r.proposalTtl, 3 days);
    assertEq(pot.members().length, 4);
    assertEq(pot.name(), 'Goa trip');
    assertTrue(factory.isPot(address(pot)));
    assertEq(factory.potsOf(chen)[0], address(pot));
    assertEq(address(pot.token()), BM.USDC);
  }

  function test_membersChipInAndStrangersCannot() public {
    _chip(asha, 100e6);
    _chip(ben, 50e6);
    assertEq(pot.balance(), 150e6);
    assertEq(pot.contributed(asha), 100e6);
    assertEq(pot.totalContributed(), 150e6);
    vm.prank(stranger);
    vm.expectRevert(NorenPot.NotMember.selector);
    pot.chipIn(10e6);
  }

  function test_smallSpendGoesOutAlone() public {
    _chip(asha, 100e6);
    vm.prank(ben);
    uint256 id = pot.spend(hotel, 20e6, bytes32('snacks'));
    assertEq(usdc.balanceOf(hotel), 20e6);
    assertTrue(pot.proposal(id).executed);
    assertEq(pot.totalSpent(), 20e6);
  }

  function test_bigSpendNeedsTwoApprovals() public {
    _chip(asha, 200e6);
    _chip(ben, 200e6);
    vm.prank(asha);
    uint256 id = pot.spend(hotel, 300e6, bytes32('hotel deposit'));
    assertEq(usdc.balanceOf(hotel), 0); // one approval of two
    assertEq(pot.proposal(id).approvals, 1);
    vm.prank(asha);
    vm.expectRevert(NorenPot.AlreadyApproved.selector);
    pot.approve(id);
    vm.expectRevert(abi.encodeWithSelector(NorenPot.NeedsApprovals.selector, 1, 2));
    pot.execute(id);
    vm.prank(chen); // chen hasn't chipped in yet, but is a member and may approve
    pot.approve(id);
    assertEq(usdc.balanceOf(hotel), 300e6);
    assertTrue(pot.proposal(id).executed);
    vm.prank(dev);
    vm.expectRevert(NorenPot.AlreadyExecuted.selector);
    pot.approve(id);
  }

  function test_strangersCannotSpendOrApprove() public {
    _chip(asha, 100e6);
    vm.startPrank(stranger);
    vm.expectRevert(NorenPot.NotMember.selector);
    pot.spend(stranger, 10e6, bytes32('mine'));
    vm.stopPrank();
    vm.prank(asha);
    uint256 id = pot.spend(hotel, 50e6, bytes32('tickets'));
    vm.prank(stranger);
    vm.expectRevert(NorenPot.NotMember.selector);
    pot.approve(id);
  }

  function test_aSmallSpendStillNeedsTheMoney() public {
    _chip(asha, 10e6);
    vm.prank(ben);
    vm.expectRevert(abi.encodeWithSelector(NorenPot.NotEnough.selector, 10e6, 15e6));
    pot.spend(hotel, 15e6, bytes32('cab'));
  }

  function test_anApprovedSpendWaitsForMoneyThenAnyoneSendsIt() public {
    _chip(asha, 100e6);
    vm.prank(asha);
    uint256 id = pot.spend(hotel, 250e6, bytes32('villa'));
    vm.prank(ben);
    pot.approve(id); // 2 of 2, but only 100 USDC in the pot
    assertFalse(pot.proposal(id).executed);
    vm.expectRevert(abi.encodeWithSelector(NorenPot.NotEnough.selector, 100e6, 250e6));
    pot.execute(id);
    _chip(chen, 150e6);
    vm.prank(stranger);
    pot.execute(id);
    assertEq(usdc.balanceOf(hotel), 250e6);
  }

  function test_aProposalExpires() public {
    _chip(asha, 500e6);
    vm.prank(asha);
    uint256 id = pot.spend(hotel, 300e6, bytes32('late'));
    vm.warp(block.timestamp + 3 days + 1);
    assertFalse(pot.isLive(id));
    vm.prank(ben);
    vm.expectRevert(NorenPot.Expired.selector);
    pot.approve(id);
  }

  function test_closeNeedsApprovalsThenEachTakesBackTheirShare() public {
    _chip(asha, 300e6);
    _chip(ben, 100e6); // asha 3/4 of the money, ben 1/4
    vm.prank(chen);
    pot.spend(hotel, 20e6, bytes32('ferry')); // 380 left
    vm.prank(asha);
    uint256 id = pot.proposeClose();
    assertFalse(pot.closed());
    vm.prank(ben);
    vm.expectRevert(NorenPot.NotClosed.selector);
    pot.claim();
    vm.prank(dev);
    pot.approve(id);
    assertTrue(pot.closed());
    assertEq(pot.balanceAtClose(), 380e6);
    uint256 a0 = usdc.balanceOf(asha);
    vm.prank(asha);
    assertEq(pot.claim(), 285e6);
    assertEq(usdc.balanceOf(asha) - a0, 285e6);
    vm.prank(ben);
    assertEq(pot.claim(), 95e6);
    vm.prank(chen);
    assertEq(pot.claim(), 0); // chipped in nothing, takes nothing
    vm.prank(asha);
    vm.expectRevert(NorenPot.AlreadyClaimed.selector);
    pot.claim();
    vm.prank(ben);
    vm.expectRevert(NorenPot.PotClosed.selector);
    pot.chipIn(1e6);
    vm.prank(ben);
    vm.expectRevert(NorenPot.PotClosed.selector);
    pot.spend(hotel, 1e6, bytes32('after'));
  }

  function test_badRulesAreRefused() public {
    address[] memory m = new address[](2);
    (m[0], m[1]) = (asha, ben);
    vm.expectRevert(NorenPot.BadRules.selector);
    factory.createPot('x', m, 3, 0, 1 days); // 3 of 2
    vm.expectRevert(NorenPot.BadRules.selector);
    factory.createPot('x', m, 0, 0, 1 days);
    vm.expectRevert(NorenPot.BadRules.selector);
    factory.createPot('x', m, 1, 0, 10 minutes); // proposals must live at least an hour
    (m[0], m[1]) = (asha, asha);
    vm.expectRevert(NorenPot.BadRules.selector);
    factory.createPot('x', m, 1, 0, 1 days); // a member twice
  }

  function test_withZeroSmallLimitEverySpendIsAProposal() public {
    address[] memory m = new address[](2);
    (m[0], m[1]) = (asha, ben);
    NorenPot strict = factory.createPot('rent', m, 2, 0, 1 days);
    vm.prank(asha);
    usdc.approve(address(strict), type(uint256).max);
    vm.prank(asha);
    strict.chipIn(50e6);
    vm.prank(asha);
    uint256 id = strict.spend(hotel, 1e6, bytes32('1 USDC'));
    assertFalse(strict.proposal(id).executed);
    vm.prank(ben);
    strict.approve(id);
    assertEq(usdc.balanceOf(hotel), 1e6);
  }
}
