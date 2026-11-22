// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from '@oz/access/Ownable2Step.sol';
import {IAggregatorV3} from './interfaces/IAggregatorV3.sol';

/// @title NorenRiskFeed
/// @notice A Chainlink AggregatorV3 view over one real Chainlink feed with an owner risk factor. Noren's
/// oracle and its Aqua makers (the NorenOraclePeg opcode) both read a stock's price through it, so a
/// risk-manager haircut moves every Noren valuation and every maker quote together. With the factor
/// at 1e18 (the default) it returns the Chainlink round unchanged: same round id, answer and timestamps,
/// and the oracle's staleness and round checks still apply to the underlying feed's data.
/// @dev The factor can only lower the price (0.05e18 to 1e18), e.g. ahead of a corporate action or in a
/// disorderly market. On a fork it is also how tests move a stock's value: Chainlink answers are frozen
/// at the fork block and Noren never mocks them.
contract NorenRiskFeed is IAggregatorV3, Ownable2Step {
  IAggregatorV3 public immutable feed;
  /// @notice 1e18-scaled factor applied to the feed's answer (1e18 = the Chainlink price).
  uint256 public factorWad = 1e18;

  event FactorSet(uint256 factorWad);

  error BadFactor(uint256 factorWad);

  constructor(IAggregatorV3 feed_, address owner_) Ownable(owner_) {
    feed = feed_;
    feed_.latestRoundData(); // a wrong address fails here, not at checkout
  }

  function setFactor(uint256 factorWad_) external onlyOwner {
    if (factorWad_ > 1e18 || factorWad_ < 0.05e18) revert BadFactor(factorWad_);
    factorWad = factorWad_;
    emit FactorSet(factorWad_);
  }

  function decimals() external view returns (uint8) {
    return feed.decimals();
  }

  function description() external view returns (string memory) {
    return feed.description();
  }

  function latestRoundData() external view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound) {
    (roundId, answer, startedAt, updatedAt, answeredInRound) = feed.latestRoundData();
    if (factorWad != 1e18 && answer > 0) answer = int256(uint256(answer) * factorWad / 1e18);
  }
}
