// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {NorenQuoter, INorenPriceFeed} from '../src/NorenQuoter.sol';

interface VmQuoter {
  function createSelectFork(string calldata) external returns (uint256);
  function envOr(string calldata, string calldata) external returns (string memory);
  function warp(uint256) external;
  function expectRevert(bytes4) external;
  function expectRevert(bytes calldata) external;
}

interface IDescribedFeed is INorenPriceFeed {
  function description() external view returns (string memory);
}

contract NorenQuoterTest {
  VmQuoter private constant vm = VmQuoter(address(uint160(uint256(keccak256('hevm cheat code')))));
  // Chainlink on Base mainnet (the same feeds packages/core/src/pricing.ts quotes invoices with).
  address private constant EUR = 0xc91D87E81faB8f93699ECf7Ee9B44D11e1D53F0F;
  address private constant CHF = 0x3A1d6444fb6a402470098E23DaD0B7E86E14252F;
  address private constant USDC = 0x7e860098F58bBFC8648a4311b374B1D669a2bc6B;
  uint256 private constant MAX_AGE = 86400 + 3600;
  NorenQuoter private quoter;

  function setUp() public {
    try vm.createSelectFork(vm.envOr('BASE_RPC', string('https://mainnet.base.org'))) returns (uint256) {}
    catch { revert('network required: Base mainnet RPC for Chainlink fork tests'); }
    quoter = new NorenQuoter();
  }

  function testAllFeedDescriptions() public view {
    address[9] memory feeds = [
      EUR, 0xCceA6576904C118037695eB71195a5425E69Fa15, CHF,
      0xA840145F87572E82519d578b1F36340368a25D5d,
      0x46e51B8cA41d709928EdA9Ae43e42193E6CDf229,
      0x9e8Ee77c76d4fa41306056D1C3196AF5da1600bd,
      0x0b0E64c05083FdF9ED7C5D3d8262c4216eFc9394,
      0x81575495532fB311Efc5C993B612564274F0949b, USDC
    ];
    for (uint256 i; i < feeds.length; i++) require(bytes(IDescribedFeed(feeds[i]).description()).length > 0, 'feed description unavailable');
  }

  function testLiveEUR() public view { _assertQuote(EUR, 690, 2); }
  function testLiveCHF() public view { _assertQuote(CHF, 1000, 2); }

  function testStalePrice() public {
    (,,,uint256 fiatUpdated,) = INorenPriceFeed(EUR).latestRoundData();
    vm.warp(block.timestamp + MAX_AGE + 1);
    vm.expectRevert(abi.encodeWithSelector(NorenQuoter.StalePrice.selector, EUR, fiatUpdated, MAX_AGE));
    quoter.quote(EUR, USDC, 690, 2, MAX_AGE);
  }

  function testZeroAmount() public {
    vm.expectRevert(NorenQuoter.ZeroAmount.selector);
    quoter.quote(EUR, USDC, 0, 2, MAX_AGE);
  }

  function _assertQuote(address fiatFeed, uint256 amount, uint8 minorDecimals) private view {
    (uint80 fiatRound, int256 fiatAnswer,, uint256 fiatUpdated,) = INorenPriceFeed(fiatFeed).latestRoundData();
    (uint80 usdcRound, int256 usdcAnswer,, uint256 usdcUpdated,) = INorenPriceFeed(USDC).latestRoundData();
    uint256 numerator = amount * uint256(fiatAnswer) * 1_000_000 * 10 ** INorenPriceFeed(USDC).decimals();
    uint256 denominator = uint256(usdcAnswer) * 10 ** (uint256(minorDecimals) + INorenPriceFeed(fiatFeed).decimals());
    uint256 expected = numerator / denominator + (numerator % denominator == 0 ? 0 : 1);
    (uint256 quoted, uint80 returnedFiatRound, uint80 returnedUsdcRound, uint256 oldest) = quoter.quote(fiatFeed, USDC, amount, minorDecimals, MAX_AGE);
    require(quoted == expected, 'wrong amount');
    require(returnedFiatRound == fiatRound && returnedUsdcRound == usdcRound, 'wrong rounds');
    require(oldest == (fiatUpdated < usdcUpdated ? fiatUpdated : usdcUpdated), 'wrong timestamp');
  }
}
