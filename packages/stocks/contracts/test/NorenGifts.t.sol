// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {MessageHashUtils} from '@oz/utils/cryptography/MessageHashUtils.sol';
import {NorenGifts, IAaveV3Pool, IGiftLiquidity} from '../src/NorenGifts.sol';
import {IB20Asset} from '../src/interfaces/IB20Asset.sol';
import {ERC20} from '@oz/token/ERC20/ERC20.sol';
import {ReentrancyGuard} from '@oz/utils/ReentrancyGuard.sol';

/// @dev An attacker's token whose transfer calls back into NorenGifts (whatever call `hook` holds).
contract HostileGiftToken is ERC20 {
  address public target;
  bytes public hook;
  constructor() ERC20('Hostile', 'HOST') { _mint(msg.sender, 1e30); }
  function arm(address target_, bytes calldata hook_) external { target = target_; hook = hook_; }
  function _update(address from, address to, uint256 value) internal override {
    super._update(from, to, value);
    if (target != address(0) && hook.length != 0) {
      (bool ok, bytes memory ret) = target.call(hook);
      if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
    }
  }
}
import {NorenLiquidity} from '../src/NorenLiquidity.sol';
import {ISwapVMRouter} from '../src/interfaces/IAquaSwapVM.sol';
import {BaseMainnet as BM} from '../script/BaseMainnet.sol';
import {BaseFork} from './BaseFork.sol';
import {NorenAssetOracle} from '../src/NorenAssetOracle.sol';

/// @notice NorenGifts on a fork of Base mainnet: real USDC in the real Aave V3 pool on Base, real NVDAc (B20), the
/// Chainlink feeds and Noren's 1inch Aqua makers on the official Aqua registry.
contract NorenGiftsTest is BaseFork {
  address internal constant AAVE_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
  NorenGifts internal gifts;

  address internal giver = makeAddr('giver');
  address internal friend = makeAddr('friend');
  address internal stranger = makeAddr('stranger');
  address internal maker = makeAddr('giftMaker');
  address internal linkKey;
  uint256 internal linkPk;

  function setUp() public override {
    super.setUp();
    gifts = new NorenGifts(usdc, IAaveV3Pool(AAVE_POOL), IGiftLiquidity(address(liquidity)), oracle);
    (linkKey, linkPk) = makeAddrAndKey('linkKey');
    _fund(BM.USDC, giver, 10_000e6);
    _fund(BM.NVDA, giver, 5e8);
    vm.startPrank(giver);
    usdc.approve(address(gifts), type(uint256).max);
    nvda.approve(address(gifts), type(uint256).max);
    vm.stopPrank();
  }

  /// @dev An Aqua maker pegged to Chainlink with both sides: USDC to buy NVDAc and NVDAc inventory to sell.
  function _shipTwoSidedMaker(uint256 usdcAmount, uint256 nvdaAmount) internal {
    NorenLiquidity.PegTerms memory t = NorenLiquidity.PegTerms({bidSpreadBps: 50, askSpreadBps: 80, closedExtraBps: 300, minPriceUsd8: 0, maxPriceUsd8: 0, salt: 7});
    _fund(BM.USDC, maker, usdcAmount);
    _fund(BM.NVDA, maker, nvdaAmount);
    (ISwapVMRouter.Order memory o,) = liquidity.buildOrder(maker, BM.NVDA, t);
    address[] memory tokens = new address[](2);
    tokens[0] = BM.USDC;
    tokens[1] = BM.NVDA;
    uint256[] memory amounts = new uint256[](2);
    amounts[0] = usdcAmount;
    amounts[1] = nvdaAmount;
    vm.startPrank(maker);
    usdc.approve(BM.AQUA, type(uint256).max);
    nvda.approve(BM.AQUA, type(uint256).max);
    aqua.ship(address(swapRouter), abi.encode(o), tokens, amounts);
    liquidity.register(BM.NVDA, t);
    vm.stopPrank();
  }

  function _sign(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
    (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
    return abi.encodePacked(r, s, v);
  }

  // ================================================================ time-lock gifts

  function test_UsdcGiftEarnsAaveInterestUntilItOpens() public {
    uint64 unlock = uint64(block.timestamp + 30 days);
    vm.prank(giver);
    uint256 id = gifts.giftTimeLock(BM.USDC, 1_000e6, unlock, uint64(block.timestamp + 365 days), friend, address(0));
    assertEq(usdc.balanceOf(address(gifts)), 0, 'the USDC sits in Aave, not idle');
    assertApproxEqAbs(gifts.giftValue(id), 1_000e6, 1);
    vm.prank(friend);
    vm.expectRevert(NorenGifts.Locked.selector);
    gifts.open(id, false, 0);
    vm.warp(unlock);
    uint256 value = gifts.giftValue(id);
    assertGt(value, 1_000e6, 'a month of real Aave V3 interest on Base');
    vm.prank(friend);
    gifts.open(id, false, 0);
    assertApproxEqAbs(usdc.balanceOf(friend), value, 1);
    vm.prank(friend);
    vm.expectRevert(NorenGifts.AlreadyDone.selector);
    gifts.open(id, false, 0);
  }

  function test_LinkGiftClaimBindsTheClaimerAndCannotBeFrontRun() public {
    vm.prank(giver);
    uint256 id = gifts.giftTimeLock(BM.NVDA, 1e8, uint64(block.timestamp), uint64(block.timestamp + 30 days), address(0), linkKey);
    bytes memory sig = _sign(linkPk, gifts.claimDigest(id, friend));
    // a stranger who sees the claim can't redirect it: the signature names the friend
    vm.expectRevert(NorenGifts.BadSignature.selector);
    gifts.claim(id, stranger, sig);
    vm.prank(stranger);
    gifts.claim(id, friend, sig); // anyone may relay it; it still goes to the friend
    assertEq(gifts.gift(id).recipient, friend);
    vm.expectRevert(NorenGifts.AlreadyDone.selector);
    gifts.claim(id, friend, sig);
    vm.prank(stranger);
    vm.expectRevert(NorenGifts.NotRecipient.selector);
    gifts.open(id, false, 0);
    vm.prank(friend);
    gifts.open(id, false, 0);
    assertEq(nvda.balanceOf(friend), 1e8, '1 NVDAc, B20 dividends included through the multiplier');
  }

  /// A stock gift keeps its B20 multiplier from the day it was made, so the apps show reinvested dividends from one
  /// read now (an old-block read of a B20 needs an archive node, and a fork can't serve it).
  function test_StockGiftRecordsItsDividendMultiplier() public {
    vm.startPrank(giver);
    uint256 stockId = gifts.giftTimeLock(BM.NVDA, 1e8, uint64(block.timestamp + 1 days), uint64(block.timestamp + 30 days), friend, address(0));
    uint256 usdcId = gifts.giftTimeLock(BM.USDC, 10e6, uint64(block.timestamp + 1 days), uint64(block.timestamp + 30 days), friend, address(0));
    vm.stopPrank();
    uint256 m = IB20Asset(BM.NVDA).multiplier();
    assertGt(m, 1e18, 'NVDA has reinvested dividends');
    assertEq(gifts.multiplierAtGift(stockId), m, 'recorded at gift time');
    assertEq(gifts.multiplierAtGift(usdcId), 0, 'USDC has no multiplier');
  }

  function test_StockGiftOpensAsUsdcForAUsClaimant() public {
    _shipMaker(maker, BM.NVDA, 10_000e6, 50, 80, 3);
    vm.prank(giver);
    uint256 id = gifts.giftTimeLock(BM.NVDA, 1e8, uint64(block.timestamp), uint64(block.timestamp + 30 days), friend, address(0));
    uint256 usd8 = oracle.price(BM.NVDA).usd8;
    vm.prank(friend);
    gifts.open(id, true, 0);
    assertEq(nvda.balanceOf(friend), 0, 'no stock delivered');
    assertApproxEqRel(usdc.balanceOf(friend), usd8 / 100, 0.06e18, 'USDC at the Chainlink price less the maker spread');
  }

  function test_UnclaimedLinkGiftGoesBackToTheGiver() public {
    vm.prank(giver);
    uint256 id = gifts.giftTimeLock(BM.USDC, 500e6, uint64(block.timestamp), uint64(block.timestamp + 7 days), address(0), linkKey);
    vm.prank(giver);
    vm.expectRevert(NorenGifts.TooEarly.selector);
    gifts.refundUnclaimed(id);
    vm.prank(stranger);
    vm.expectRevert(NorenGifts.NotGiver.selector);
    gifts.refundUnclaimed(id);
    vm.warp(block.timestamp + 7 days + 1);
    bytes memory sig = _sign(linkPk, gifts.claimDigest(id, friend));
    vm.expectRevert(NorenGifts.TooLate.selector);
    gifts.claim(id, friend, sig);
    uint256 before = usdc.balanceOf(giver);
    vm.prank(giver);
    gifts.refundUnclaimed(id);
    assertGe(usdc.balanceOf(giver) - before, 500e6, 'principal plus a week of interest');
  }

  function test_ClaimedGiftCannotBeRefunded() public {
    vm.prank(giver);
    uint256 id = gifts.giftTimeLock(BM.USDC, 100e6, uint64(block.timestamp + 365 days), uint64(block.timestamp + 7 days), address(0), linkKey);
    gifts.claim(id, friend, _sign(linkPk, gifts.claimDigest(id, friend)));
    vm.warp(block.timestamp + 8 days);
    vm.prank(giver);
    vm.expectRevert(NorenGifts.AlreadyDone.selector);
    gifts.refundUnclaimed(id);
  }

  function test_BadGiftInputs() public {
    vm.startPrank(giver);
    vm.expectRevert(NorenGifts.BadGift.selector);
    gifts.giftTimeLock(BM.USDC, 0, 0, uint64(block.timestamp + 1), friend, address(0));
    vm.expectRevert(NorenGifts.BadGift.selector);
    gifts.giftTimeLock(BM.USDC, 1e6, 0, uint64(block.timestamp + 1), friend, linkKey); // both a recipient and a link
    vm.expectRevert(NorenGifts.BadGift.selector);
    gifts.giftTimeLock(BM.USDC, 1e6, 0, uint64(block.timestamp + 1), address(0), address(0));
    vm.expectRevert(NorenGifts.BadGift.selector);
    gifts.giftTimeLock(BM.USDC, 1e6, 0, uint64(block.timestamp), friend, address(0));
    vm.stopPrank();
  }

  // ================================================================ Secret Santa circles

  address[4] internal people;
  uint256 internal invitePk;
  address internal inviteKey;
  uint256 internal circleT0;
  bytes32 internal constant SEED = keccak256('the organiser keeps this until joining closes');

  /// @dev Joining closes in 1 h and the reveal is 2 h out: a fork's Chainlink answers are frozen at the fork block and
  /// the Aqua makers refuse a round older than 25 h, so the circle runs in hours here (real circles run in weeks).
  function _circle(bool organiserPays) internal returns (uint256 id) {
    (inviteKey, invitePk) = makeAddrAndKey('invite');
    people = [makeAddr('asha'), makeAddr('ben'), makeAddr('chen'), makeAddr('dara')];
    circleT0 = block.timestamp;
    vm.prank(giver);
    id = gifts.createCircle(50e6, uint64(block.timestamp + 1 hours), uint64(block.timestamp + 2 hours), organiserPays, inviteKey, keccak256(abi.encode(SEED)));
    for (uint256 i; i < 4; ++i) {
      if (!organiserPays) _fund(BM.USDC, people[i], 50e6);
      vm.startPrank(people[i]);
      usdc.approve(address(gifts), type(uint256).max);
      gifts.joinCircle(id, _sign(invitePk, gifts.joinDigest(id, people[i])));
      vm.stopPrank();
    }
  }

  function test_SecretSantaDrawIsOneCycleAndUnwrapsTogether() public {
    _shipTwoSidedMaker(20_000e6, 50e8);
    uint256 id = _circle(false);
    assertEq(usdc.balanceOf(address(gifts)), 200e6, 'four sealed 50 USDC budgets');
    vm.prank(giver);
    vm.expectRevert(NorenGifts.TooEarly.selector);
    gifts.draw(id, SEED);
    vm.warp(circleT0 + 1 hours + 1);
    vm.prank(giver);
    vm.expectRevert(NorenGifts.BadSeed.selector);
    gifts.draw(id, keccak256('another seed'));
    vm.prank(giver);
    gifts.draw(id, SEED);

    // one cycle: everyone gives once and receives once, nobody draws themself
    address[4] memory giftee;
    for (uint256 i; i < 4; ++i) {
      giftee[i] = gifts.gifteeOf(id, people[i]);
      assertTrue(giftee[i] != people[i], 'nobody draws themself');
      for (uint256 j; j < i; ++j) assertTrue(giftee[i] != giftee[j], 'each person is drawn once');
    }

    // asha and ben pick NVDAc, chen picks USDC, dara never picks; ben's giftee asks for USDC (a US person)
    for (uint256 i; i < 3; ++i) {
      address token = i < 2 ? BM.NVDA : BM.USDC;
      bytes32 salt = keccak256(abi.encode('salt', i));
      vm.startPrank(people[i]);
      gifts.commitPick(id, keccak256(abi.encode(token, salt, people[i], id)));
      gifts.revealPick(id, token, salt);
      vm.stopPrank();
    }
    vm.prank(giftee[1]);
    gifts.setWantsUsdc(id, true);
    vm.expectRevert(NorenGifts.TooEarly.selector);
    gifts.unwrap(id);
    vm.warp(circleT0 + 2 hours);
    gifts.unwrap(id);

    assertGt(nvda.balanceOf(giftee[0]), 0, 'asha bought her giftee NVDAc');
    assertEq(nvda.balanceOf(giftee[1]), 0, 'ben\'s giftee asked for USDC');
    assertGe(usdc.balanceOf(giftee[1]), 50e6);
    assertGe(usdc.balanceOf(giftee[3]), 50e6, 'chen picked USDC');
    assertEq(usdc.balanceOf(address(gifts)), 0, 'every budget delivered');
    vm.expectRevert(abi.encodeWithSelector(NorenGifts.WrongState.selector, NorenGifts.CircleState.Unwrapped));
    gifts.unwrap(id);
  }

  function test_OrganiserPaysForEveryone() public {
    uint256 id = _circle(true);
    assertEq(usdc.balanceOf(address(gifts)), 0, 'members paid nothing');
    vm.warp(circleT0 + 1 hours + 1);
    uint256 before = usdc.balanceOf(giver);
    vm.prank(giver);
    gifts.draw(id, SEED);
    assertEq(before - usdc.balanceOf(giver), 200e6, 'the organiser funds all four budgets at the draw');
    vm.warp(circleT0 + 2 hours);
    gifts.unwrap(id);
    for (uint256 i; i < 4; ++i) assertEq(usdc.balanceOf(people[i]), 50e6, 'no picks: everyone receives the USDC budget');
  }

  function test_CircleAttacks() public {
    uint256 id = _circle(false);
    // a forged invite, a second join, a pick that doesn't match its seal
    bytes memory ashaInvite = _sign(invitePk, gifts.joinDigest(id, people[0]));
    vm.prank(stranger);
    vm.expectRevert(NorenGifts.BadSignature.selector);
    gifts.joinCircle(id, ashaInvite);
    vm.prank(people[0]);
    vm.expectRevert(NorenGifts.AlreadyDone.selector);
    gifts.joinCircle(id, ashaInvite);
    vm.prank(people[0]);
    vm.expectRevert(abi.encodeWithSelector(NorenGifts.WrongState.selector, NorenGifts.CircleState.Open));
    gifts.commitPick(id, bytes32(uint256(1)));
    vm.warp(circleT0 + 1 hours + 1);
    vm.prank(stranger);
    vm.expectRevert(NorenGifts.NotOrganiser.selector);
    gifts.draw(id, SEED);
    vm.prank(giver);
    gifts.draw(id, SEED);
    vm.startPrank(people[0]);
    gifts.commitPick(id, keccak256(abi.encode(BM.NVDA, bytes32('s'), people[0], id)));
    vm.expectRevert(NorenGifts.BadPick.selector);
    gifts.revealPick(id, BM.TSLA, bytes32('s'));
    vm.stopPrank();
    vm.prank(stranger);
    vm.expectRevert(NorenGifts.NotMember.selector);
    gifts.setWantsUsdc(id, true);
    vm.expectRevert(NorenGifts.NotOrganiser.selector);
    gifts.buyForGift(BM.NVDA, 1e6, stranger);
  }

  function test_TooFewMembersRefundsEveryone() public {
    (inviteKey, invitePk) = makeAddrAndKey('invite');
    vm.prank(giver);
    uint256 id = gifts.createCircle(50e6, uint64(block.timestamp + 1 days), uint64(block.timestamp + 5 days), false, inviteKey, keccak256(abi.encode(SEED)));
    _fund(BM.USDC, friend, 50e6);
    vm.startPrank(friend);
    usdc.approve(address(gifts), 50e6);
    gifts.joinCircle(id, _sign(invitePk, gifts.joinDigest(id, friend)));
    vm.stopPrank();
    vm.expectRevert(NorenGifts.TooEarly.selector);
    gifts.cancelCircle(id);
    vm.warp(block.timestamp + 1 days + 1);
    vm.prank(giver);
    vm.expectRevert(NorenGifts.TooEarly.selector);
    gifts.draw(id, SEED);
    gifts.cancelCircle(id);
    assertEq(usdc.balanceOf(friend), 50e6, 'the budget came back');
  }

  // ================================================================ market-lock gifts

  uint256 internal tStart; // storage, not a local: via-ir re-reads block.timestamp after vm.warp

  function _marketGift(bool above, uint128 thresholdUsd8, address recipient, address signer) internal returns (uint256 id) {
    vm.prank(giver);
    id = gifts.giftMarketLock(BM.NVDA, 1e8, BM.NVDA, above, thresholdUsd8, uint64(block.timestamp + 30 days), recipient, signer);
  }

  function test_MarketLockOpensWhenThePriceCrosses() public {
    uint256 p = oracle.price(BM.NVDA).usd8;
    // "opens if NVIDIA drops 5%": not yet at the real price
    uint256 id = _marketGift(false, uint128((p * 95) / 100), friend, address(0));
    assertFalse(gifts.marketConditionMet(id));
    vm.prank(friend);
    vm.expectRevert(NorenGifts.NotYet.selector);
    gifts.open(id, false, 0);
    // a 10% move through Noren's risk feed (the real Chainlink answer x 0.9): now it opens
    _setMultiplier(BM.NVDA, 0.9e18);
    assertTrue(gifts.marketConditionMet(id));
    vm.prank(friend);
    gifts.open(id, false, 0);
    assertEq(nvda.balanceOf(friend), 1e8);
  }

  function test_MarketLockNeverOpensOnAFrozenFeed() public {
    uint256 p = oracle.price(BM.NVDA).usd8;
    uint256 id = _marketGift(false, uint128(p * 2), friend, address(0)); // the condition holds at the real price
    assertTrue(gifts.marketConditionMet(id));
    // four days with no new Chainlink round (a fork's feed is frozen): past every staleness limit
    vm.warp(block.timestamp + 4 days);
    vm.prank(friend);
    vm.expectPartialRevert(NorenAssetOracle.StalePrice.selector);
    gifts.open(id, false, 0);
  }

  function test_MarketLockExpiresBackToTheGiver() public {
    tStart = block.timestamp;
    uint256 p = oracle.price(BM.NVDA).usd8;
    uint256 id = _marketGift(true, uint128(p * 2), friend, address(0)); // "opens if NVIDIA doubles"
    vm.prank(giver);
    vm.expectRevert(NorenGifts.TooEarly.selector);
    gifts.refundUnclaimed(id);
    vm.warp(tStart + 30 days + 1);
    vm.prank(friend);
    vm.expectRevert(NorenGifts.TooLate.selector);
    gifts.open(id, false, 0);
    uint256 before = nvda.balanceOf(giver);
    vm.prank(giver);
    gifts.refundUnclaimed(id);
    assertEq(nvda.balanceOf(giver) - before, 1e8, 'it never doubled: the share goes back');
  }

  function test_MarketLockReplays() public {
    uint256 p = oracle.price(BM.NVDA).usd8;
    uint256 a = _marketGift(false, uint128(p * 2), address(0), linkKey);
    uint256 b = _marketGift(false, uint128(p * 2), address(0), linkKey);
    bytes memory sigA = _sign(linkPk, gifts.claimDigest(a, friend));
    gifts.claim(a, friend, sigA);
    vm.expectRevert(NorenGifts.BadSignature.selector);
    gifts.claim(b, friend, sigA); // a signature for gift a can't claim gift b
    vm.expectRevert(NorenGifts.AlreadyDone.selector);
    gifts.claim(a, stranger, sigA);
    vm.prank(friend);
    gifts.open(a, false, 0);
    vm.prank(friend);
    vm.expectRevert(NorenGifts.AlreadyDone.selector);
    gifts.open(a, false, 0);
    vm.prank(giver);
    vm.expectRevert(NorenGifts.BadGift.selector);
    gifts.giftMarketLock(BM.NVDA, 1e8, address(0), true, 1, uint64(block.timestamp + 1 days), friend, address(0));
  }

  // ================================================================ group stocking

  function _stocking(address token) internal returns (uint256 id) {
    tStart = block.timestamp;
    vm.prank(giver);
    id = gifts.createStocking(friend, token, uint64(block.timestamp + 1 hours));
    address[3] memory chippers = [makeAddr('ana'), makeAddr('bo'), makeAddr('cy')];
    uint128[3] memory amounts = [uint128(50e6), 30e6, 20e6];
    for (uint256 i; i < 3; ++i) {
      _fund(BM.USDC, chippers[i], amounts[i]);
      vm.startPrank(chippers[i]);
      usdc.approve(address(gifts), amounts[i]);
      gifts.chipIn(id, amounts[i]);
      vm.stopPrank();
    }
  }

  function test_GroupStockingBuysTheStockForTheRecipient() public {
    _shipTwoSidedMaker(20_000e6, 50e8);
    uint256 id = _stocking(BM.NVDA);
    (NorenGifts.Stocking memory k, address[] memory chippers) = gifts.stocking(id);
    assertEq(k.total, 100e6);
    assertEq(chippers.length, 3, 'who chipped in is public');
    vm.expectRevert(NorenGifts.TooEarly.selector);
    gifts.closeStocking(id);
    vm.warp(tStart + 1 hours);
    _fund(BM.USDC, stranger, 1e6);
    vm.startPrank(stranger);
    usdc.approve(address(gifts), 1e6);
    vm.expectRevert(NorenGifts.TooLate.selector);
    gifts.chipIn(id, 1e6);
    vm.stopPrank();
    gifts.closeStocking(id);
    assertGt(nvda.balanceOf(friend), 0, 'the pot bought NVDAc');
    assertEq(usdc.balanceOf(address(gifts)), 0, 'and the change went with it');
    vm.expectRevert(NorenGifts.AlreadyDone.selector);
    gifts.closeStocking(id);
  }

  function test_GroupStockingUsdcForAUsRecipient() public {
    _shipTwoSidedMaker(20_000e6, 50e8);
    uint256 id = _stocking(BM.NVDA);
    vm.prank(stranger);
    vm.expectRevert(NorenGifts.NotRecipient.selector);
    gifts.setStockingWantsUsdc(id, true);
    vm.prank(friend);
    gifts.setStockingWantsUsdc(id, true);
    vm.warp(tStart + 1 hours);
    gifts.closeStocking(id);
    assertEq(nvda.balanceOf(friend), 0);
    assertEq(usdc.balanceOf(friend), 100e6);
  }

  function test_GroupStockingOnAFrozenFeedDeliversUsdc() public {
    _shipTwoSidedMaker(20_000e6, 50e8);
    uint256 id = _stocking(BM.NVDA);
    vm.warp(tStart + 4 days); // no new round: the oracle refuses the price, so the pot is never sold at a stale one
    gifts.closeStocking(id);
    assertEq(nvda.balanceOf(friend), 0);
    assertEq(usdc.balanceOf(friend), 100e6, 'USDC, not a stock bought at a frozen price');
  }

  /// @notice A stock delivery with too little gas reverts instead of quietly falling back to USDC (a gas estimate
  /// can't stop at the fallback).
  function test_StockDeliveryNeedsGasForTheBuy() public {
    _shipTwoSidedMaker(20_000e6, 50e8);
    uint256 id = _stocking(BM.NVDA);
    vm.warp(tStart + 1 hours);
    vm.expectRevert(NorenGifts.NeedMoreGas.selector);
    gifts.closeStocking{gas: 900_000}(id);
    gifts.closeStocking(id);
    assertGt(nvda.balanceOf(friend), 0, 'with enough gas the pot buys NVDAc');
  }

  /// Security pass: a gift in a hostile token can't re-enter NorenGifts from its transfer (open, refunds).
  function test_Attack_HostileTokenGiftCannotReenter() public {
    HostileGiftToken t = new HostileGiftToken();
    t.transfer(giver, 1_000e18);
    vm.startPrank(giver);
    t.approve(address(gifts), type(uint256).max);
    uint256 a = gifts.giftTimeLock(address(t), 10e18, uint64(block.timestamp), uint64(block.timestamp + 30 days), friend, address(0));
    // gift b's recipient is the token itself, so its hook can call open(b) as the recipient during open(a)
    uint256 b = gifts.giftTimeLock(address(t), 10e18, uint64(block.timestamp), uint64(block.timestamp + 30 days), address(t), address(0));
    vm.stopPrank();
    t.arm(address(gifts), abi.encodeCall(NorenGifts.open, (b, false, 0)));
    vm.prank(friend);
    vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
    gifts.open(a, false, 0);
    t.arm(address(0), '');
    vm.prank(friend);
    gifts.open(a, false, 0);
    assertEq(t.balanceOf(friend), 10e18, 'without the hook the gift opens normally');
  }

  /// Security pass: opening a stock gift as USDC enforces the recipient's floor (the apps pass the Chainlink value
  /// less 5%), so a bad fill can't pay out less.
  function test_OpenAsUsdcEnforcesTheFloor() public {
    _shipMaker(maker, BM.NVDA, 10_000e6, 50, 80, 3);
    vm.prank(giver);
    uint256 id = gifts.giftTimeLock(BM.NVDA, 1e8, uint64(block.timestamp), uint64(block.timestamp + 30 days), friend, address(0));
    uint256 usd6 = oracle.price(BM.NVDA).usd8 / 100;
    vm.prank(friend);
    vm.expectRevert();
    gifts.open(id, true, usd6 * 2); // a floor above any honest fill reverts
    vm.prank(friend);
    gifts.open(id, true, (usd6 * 95) / 100);
    assertGe(usdc.balanceOf(friend), (usd6 * 95) / 100, 'paid at least the floor');
  }
}
