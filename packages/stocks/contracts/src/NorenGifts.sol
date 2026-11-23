// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {SafeERC20} from '@oz/token/ERC20/utils/SafeERC20.sol';
import {ReentrancyGuard} from '@oz/utils/ReentrancyGuard.sol';
import {ECDSA} from '@oz/utils/cryptography/ECDSA.sol';
import {MessageHashUtils} from '@oz/utils/cryptography/MessageHashUtils.sol';
import {NorenAssetOracle} from './NorenAssetOracle.sol';

/// @dev The one B20 read gifts need: shares per raw token, which rises as dividends are reinvested.
interface IB20Multiplier {
  function multiplier() external view returns (uint256);
}

/// @notice Aave V3 Pool (Base: 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5).
interface IAaveV3Pool {
  function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external;
  function withdraw(address asset, uint256 amount, address to) external returns (uint256);
  function getReserveNormalizedIncome(address asset) external view returns (uint256);
}

/// @notice The part of NorenLiquidity (1inch Aqua makers pegged to Chainlink) that gifts use.
interface IGiftLiquidity {
  function sellExactAsset(address asset, uint256 assetIn, uint256 minUsdcOut, address to) external returns (uint256 usdcOut, bytes32 strategyHash);
  function bestAskForAsset(address asset, uint256 assetOut) external view returns (bytes32 strategyHash, uint256 usdcIn);
  function buyFromMakers(address asset, uint256 assetOut, uint256 maxUsdcIn, address to) external returns (uint256 usdcIn, bytes32 strategyHash);
}

/// @title NorenGifts
/// @notice Gifts of Coinbase tokenized stocks or USDC on Base.
///
/// Time-lock gifts: the giver locks a stock or USDC until a date, for a known wallet or for whoever opens a link
/// (the link carries a one-time key; the claim is a signature binding the claimer's address, so nobody can front-run
/// it). A stock keeps earning: B20 reinvests dividends through its multiplier. USDC earns Aave V3 interest while it
/// waits (variable rate, shown as such). On opening, the recipient can take USDC instead of the stock (a US
/// claimant must), sold to a 1inch Aqua maker at the Chainlink price. A gift nobody claims by its claim deadline goes
/// back to the giver.
///
/// Secret Santa circles: the organiser sets a USDC budget, a join deadline and a reveal day, and commits a seed hash.
/// Members join through one invite link. After joining closes the organiser reveals the seed; mixed with a blockhash
/// it fixes the draw (a single cycle, so nobody draws themself). Each Santa commits a sealed pick (a stock or USDC);
/// on reveal day anyone unwraps the circle: every pick is bought with the Santa's budget and lands with the giftee at
/// once. "Organiser pays" mode funds every budget from the organiser alone.
/// No owner, no admin withdraw, no upgrade.
contract NorenGifts is ReentrancyGuard {
  using SafeERC20 for IERC20;

  uint256 internal constant RAY = 1e27;
  uint256 public constant MAX_MEMBERS = 20;
  uint256 public constant MIN_MEMBERS = 3;
  /// @notice Gas reserved for buying one stock gift through the Aqua makers (a buy measured ~0.8M on a Base fork).
  uint256 public constant BUY_GAS = 1_500_000;

  IERC20 public immutable usdc;
  IAaveV3Pool public immutable aave;
  IGiftLiquidity public immutable liquidity;
  NorenAssetOracle public immutable oracle;

  // ---------------------------------------------------------------- time-lock gifts

  struct Gift {
    address giver;
    address token;
    address recipient;
    address claimSigner;
    uint128 amount; // stock: raw units; USDC: principal
    uint128 scaled; // USDC in Aave: amount / normalized income at deposit (ray)
    uint64 unlockAt;
    uint64 claimBy;
    bool opened;
    bool refunded;
  }

  mapping(uint256 id => Gift) internal _gifts;
  struct MarketLock {
    address asset;
    uint128 thresholdUsd8;
    bool above;
  }
  mapping(uint256 id => MarketLock) public marketLock;
  /// @notice A stock gift's B20 dividend multiplier when it was made (0 for USDC or a token without one). Clients
  /// compare it with the multiplier now to show reinvested dividends without an archive read of an old block.
  mapping(uint256 id => uint256) public multiplierAtGift;

  // ---------------------------------------------------------------- group stocking

  struct Stocking {
    address organiser;
    address recipient;
    address token; // the stock the pot buys (or USDC)
    uint64 closesAt;
    bool closed;
    bool wantsUsdc;
    uint128 total;
  }
  uint256 public constant MAX_CHIPPERS = 50;
  mapping(uint256 id => Stocking) internal _stockings;
  mapping(uint256 id => mapping(address => uint128)) public chippedIn;
  mapping(uint256 id => address[]) internal _chippers;
  uint256 public stockingCount;
  uint256 public giftCount;

  // ---------------------------------------------------------------- circles

  enum CircleState { None, Open, Drawn, Unwrapped }

  struct Circle {
    address organiser;
    address inviteSigner;
    uint128 budget;
    uint64 joinUntil;
    uint64 revealAt;
    bool organiserPays;
    CircleState state;
    bytes32 seedHash;
    bytes32 randomness;
  }

  struct Member {
    bool joined;
    bool wantsUsdc;
    bytes32 pickHash;
    address pick;
    bool picked;
  }

  mapping(uint256 id => Circle) internal _circles;
  mapping(uint256 id => address[]) internal _members;
  mapping(uint256 id => mapping(address => Member)) public member;
  uint256 public circleCount;

  event Gifted(uint256 indexed id, address indexed giver, address token, uint256 amount, address recipient, uint64 unlockAt, uint64 claimBy, bool earning);
  event Claimed(uint256 indexed id, address indexed recipient);
  event Opened(uint256 indexed id, address indexed recipient, address token, uint256 amount, bool asUsdc);
  event GiftRefunded(uint256 indexed id, address indexed giver, uint256 amount);
  event CircleCreated(uint256 indexed id, address indexed organiser, uint256 budget, uint64 joinUntil, uint64 revealAt, bool organiserPays);
  event Joined(uint256 indexed id, address indexed member);
  event Drawn(uint256 indexed id, bytes32 randomness, uint256 members);
  event PickCommitted(uint256 indexed id, address indexed santa);
  event PickRevealed(uint256 indexed id, address indexed santa, address token);
  event Delivered(uint256 indexed id, address indexed santa, address indexed giftee, address token, uint256 amount);
  event CircleCancelled(uint256 indexed id);
  event MarketLocked(uint256 indexed id, address asset, bool above, uint256 thresholdUsd8);
  event StockingCreated(uint256 indexed id, address indexed organiser, address indexed recipient, address token, uint64 closesAt);
  event ChippedIn(uint256 indexed id, address indexed from, uint256 amount, uint256 total);
  event StockingClosed(uint256 indexed id, address indexed recipient, address token, uint256 amount, uint256 total);

  error BadGift();
  error NotRecipient();
  error NotGiver();
  error Locked();
  error AlreadyDone();
  error BadSignature();
  error TooLate();
  error TooEarly();
  error NotOrganiser();
  error NotMember();
  error WrongState(CircleState state);
  error Full();
  error BadSeed();
  error BadPick();
  error NoSwap();
  error NotYet();
  error NeedMoreGas();

  constructor(IERC20 usdc_, IAaveV3Pool aave_, IGiftLiquidity liquidity_, NorenAssetOracle oracle_) {
    usdc = usdc_;
    aave = aave_;
    liquidity = liquidity_;
    oracle = oracle_;
  }

  // ================================================================ time-lock gifts

  /// @notice Locks `amount` of `token` until `unlockAt` for `recipient`, or (recipient = 0) for whoever holds the link
  /// key whose address is `claimSigner`. Unclaimed after `claimBy`, the giver can take it back.
  function giftTimeLock(address token, uint128 amount, uint64 unlockAt, uint64 claimBy, address recipient, address claimSigner)
    external
    nonReentrant
    returns (uint256 id)
  {
    id = _lock(token, amount, unlockAt, claimBy, recipient, claimSigner);
  }

  /// @notice A market-lock gift: it opens when `asset`'s Chainlink price (through NorenAssetOracle, with its staleness,
  /// pause and sequencer guards) is at or above (`above`) or at or below `thresholdUsd8`. A stale or frozen price
  /// can't open it. If it hasn't opened by `claimBy`, the giver can take it back.
  function giftMarketLock(address token, uint128 amount, address asset, bool above, uint128 thresholdUsd8, uint64 claimBy, address recipient, address claimSigner)
    external
    nonReentrant
    returns (uint256 id)
  {
    if (asset == address(0) || thresholdUsd8 == 0 || address(oracle) == address(0)) revert BadGift();
    oracle.price(asset); // the asset must be priced by the oracle now
    id = _lock(token, amount, 0, claimBy, recipient, claimSigner);
    marketLock[id] = MarketLock(asset, thresholdUsd8, above);
    emit MarketLocked(id, asset, above, thresholdUsd8);
  }

  function _lock(address token, uint128 amount, uint64 unlockAt, uint64 claimBy, address recipient, address claimSigner) internal returns (uint256 id) {
    if (amount == 0 || (recipient == address(0)) == (claimSigner == address(0)) || claimBy <= block.timestamp) revert BadGift();
    id = ++giftCount;
    Gift storage g = _gifts[id];
    g.giver = msg.sender;
    g.token = token;
    g.recipient = recipient;
    g.claimSigner = claimSigner;
    g.amount = amount;
    g.unlockAt = unlockAt;
    g.claimBy = claimBy;
    uint256 before = IERC20(token).balanceOf(address(this));
    IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
    if (IERC20(token).balanceOf(address(this)) - before != amount) revert BadGift();
    bool earning = token == address(usdc) && address(aave) != address(0);
    if (earning) {
      usdc.forceApprove(address(aave), amount);
      aave.supply(address(usdc), amount, address(this), 0);
      g.scaled = uint128((uint256(amount) * RAY) / aave.getReserveNormalizedIncome(address(usdc)));
    }
    if (!earning) {
      try IB20Multiplier(token).multiplier() returns (uint256 m) { multiplierAtGift[id] = m; } catch {}
    }
    emit Gifted(id, msg.sender, token, amount, recipient, unlockAt, claimBy, earning);
  }

  /// @notice Whether a market-lock gift's condition holds now (reverts on a stale, paused or unsupported price).
  function marketConditionMet(uint256 id) public view returns (bool) {
    MarketLock memory m = marketLock[id];
    if (m.asset == address(0)) return true;
    uint256 usd8 = oracle.price(m.asset).usd8;
    return m.above ? usd8 >= m.thresholdUsd8 : usd8 <= m.thresholdUsd8;
  }

  /// @notice The digest the link key signs to give the gift to `recipient`.
  function claimDigest(uint256 id, address recipient) public view returns (bytes32) {
    return MessageHashUtils.toEthSignedMessageHash(keccak256(abi.encode(block.chainid, address(this), 'noren-gift', id, recipient)));
  }

  /// @notice Claims a link gift for `recipient` with the link key's signature (anyone can submit it).
  function claim(uint256 id, address recipient, bytes calldata signature) external {
    Gift storage g = _gifts[id];
    if (g.claimSigner == address(0) || g.recipient != address(0) || g.refunded) revert AlreadyDone();
    if (block.timestamp > g.claimBy) revert TooLate();
    if (recipient == address(0) || ECDSA.recover(claimDigest(id, recipient), signature) != g.claimSigner) revert BadSignature();
    g.recipient = recipient;
    emit Claimed(id, recipient);
  }

  /// @notice After the unlock date, the recipient takes the gift: the stock (or USDC for it, `asUsdc`, sold to an Aqua
  /// maker at the Chainlink price with at least `minUsdcOut`), or the USDC with its interest.
  function open(uint256 id, bool asUsdc, uint256 minUsdcOut) external nonReentrant {
    Gift storage g = _gifts[id];
    if (msg.sender != g.recipient) revert NotRecipient();
    if (g.opened || g.refunded) revert AlreadyDone();
    if (block.timestamp < g.unlockAt) revert Locked();
    if (marketLock[id].asset != address(0)) {
      if (block.timestamp > g.claimBy) revert TooLate();
      if (!marketConditionMet(id)) revert NotYet();
    }
    g.opened = true;
    if (g.token == address(usdc)) {
      uint256 out = _withdrawUsdc(g, msg.sender);
      emit Opened(id, msg.sender, address(usdc), out, false);
    } else if (asUsdc) {
      if (address(liquidity) == address(0)) revert NoSwap();
      IERC20(g.token).forceApprove(address(liquidity), g.amount);
      (uint256 out,) = liquidity.sellExactAsset(g.token, g.amount, minUsdcOut, msg.sender);
      emit Opened(id, msg.sender, address(usdc), out, true);
    } else {
      IERC20(g.token).safeTransfer(msg.sender, g.amount);
      emit Opened(id, msg.sender, g.token, g.amount, false);
    }
  }

  /// @notice A gift nobody claimed by its deadline goes back to the giver (with any interest it earned).
  function refundUnclaimed(uint256 id) external nonReentrant {
    Gift storage g = _gifts[id];
    if (msg.sender != g.giver) revert NotGiver();
    if (g.opened || g.refunded || (g.recipient != address(0) && marketLock[id].asset == address(0))) revert AlreadyDone();
    if (block.timestamp <= g.claimBy) revert TooEarly();
    g.refunded = true;
    uint256 out = g.token == address(usdc) ? _withdrawUsdc(g, msg.sender) : _send(g.token, msg.sender, g.amount);
    emit GiftRefunded(id, msg.sender, out);
  }

  function gift(uint256 id) external view returns (Gift memory) {
    return _gifts[id];
  }

  /// @notice What the gift holds now: raw stock units, or USDC principal plus Aave interest.
  function giftValue(uint256 id) public view returns (uint256) {
    Gift storage g = _gifts[id];
    if (g.opened || g.refunded) return 0;
    if (g.token != address(usdc) || g.scaled == 0) return g.amount;
    return (uint256(g.scaled) * aave.getReserveNormalizedIncome(address(usdc))) / RAY;
  }

  function _withdrawUsdc(Gift storage g, address to) internal returns (uint256) {
    if (g.scaled == 0) return _send(address(usdc), to, g.amount);
    uint256 value = (uint256(g.scaled) * aave.getReserveNormalizedIncome(address(usdc))) / RAY;
    return aave.withdraw(address(usdc), value, to);
  }

  function _send(address token, address to, uint256 amount) internal returns (uint256) {
    IERC20(token).safeTransfer(to, amount);
    return amount;
  }

  // ================================================================ group stocking

  /// @notice Many people chip in USDC for one person; when it closes the pot buys `token` (a stock, or stays USDC)
  /// through the Aqua makers at the Chainlink price and lands with the recipient. Every contribution is public.
  function createStocking(address recipient, address token, uint64 closesAt) external returns (uint256 id) {
    if (recipient == address(0) || closesAt <= block.timestamp) revert BadGift();
    id = ++stockingCount;
    _stockings[id] = Stocking(msg.sender, recipient, token, closesAt, false, false, 0);
    emit StockingCreated(id, msg.sender, recipient, token, closesAt);
  }

  function chipIn(uint256 id, uint128 amount) external nonReentrant {
    Stocking storage k = _stockings[id];
    if (k.recipient == address(0) || amount == 0) revert BadGift();
    if (k.closed || block.timestamp >= k.closesAt) revert TooLate();
    if (chippedIn[id][msg.sender] == 0) {
      if (_chippers[id].length >= MAX_CHIPPERS) revert Full();
      _chippers[id].push(msg.sender);
    }
    usdc.safeTransferFrom(msg.sender, address(this), amount);
    chippedIn[id][msg.sender] += amount;
    k.total += amount;
    emit ChippedIn(id, msg.sender, amount, k.total);
  }

  /// @notice The recipient can take the pot as USDC (a US person must).
  function setStockingWantsUsdc(uint256 id, bool wants) external {
    Stocking storage k = _stockings[id];
    if (msg.sender != k.recipient) revert NotRecipient();
    if (k.closed) revert AlreadyDone();
    k.wantsUsdc = wants;
  }

  /// @notice After it closes, anyone delivers the pot: the stock bought for it (USDC on a stale price, no maker
  /// liquidity, or when the recipient asked for USDC).
  function closeStocking(uint256 id) external nonReentrant {
    Stocking storage k = _stockings[id];
    if (k.recipient == address(0)) revert BadGift();
    if (k.closed) revert AlreadyDone();
    if (block.timestamp < k.closesAt) revert TooEarly();
    k.closed = true;
    (address got, uint256 amount) = k.total == 0 ? (address(usdc), 0) : _deliver(k.wantsUsdc ? address(usdc) : k.token, k.total, k.recipient);
    emit StockingClosed(id, k.recipient, got, amount, k.total);
  }

  function stocking(uint256 id) external view returns (Stocking memory s, address[] memory chippers) {
    return (_stockings[id], _chippers[id]);
  }

  // ================================================================ Secret Santa circles

  function createCircle(uint128 budget, uint64 joinUntil, uint64 revealAt, bool organiserPays, address inviteSigner, bytes32 seedHash)
    external
    returns (uint256 id)
  {
    if (budget == 0 || joinUntil <= block.timestamp || revealAt <= joinUntil || inviteSigner == address(0) || seedHash == bytes32(0)) revert BadGift();
    id = ++circleCount;
    _circles[id] = Circle(msg.sender, inviteSigner, budget, joinUntil, revealAt, organiserPays, CircleState.Open, seedHash, bytes32(0));
    emit CircleCreated(id, msg.sender, budget, joinUntil, revealAt, organiserPays);
  }

  function joinDigest(uint256 id, address who) public view returns (bytes32) {
    return MessageHashUtils.toEthSignedMessageHash(keccak256(abi.encode(block.chainid, address(this), 'noren-circle', id, who)));
  }

  /// @notice Joins with the invite link key's signature over the joiner's address; pays the budget unless the
  /// organiser pays.
  function joinCircle(uint256 id, bytes calldata invite) external nonReentrant {
    Circle storage c = _circles[id];
    if (c.state != CircleState.Open) revert WrongState(c.state);
    if (block.timestamp > c.joinUntil) revert TooLate();
    if (member[id][msg.sender].joined) revert AlreadyDone();
    if (_members[id].length >= MAX_MEMBERS) revert Full();
    if (ECDSA.recover(joinDigest(id, msg.sender), invite) != c.inviteSigner) revert BadSignature();
    member[id][msg.sender].joined = true;
    _members[id].push(msg.sender);
    if (!c.organiserPays) usdc.safeTransferFrom(msg.sender, address(this), c.budget);
    emit Joined(id, msg.sender);
  }

  /// @notice After joining closes, the organiser reveals the committed seed; with the previous blockhash it fixes the
  /// draw. In "organiser pays" mode the organiser funds every budget here.
  function draw(uint256 id, bytes32 seed) external nonReentrant {
    Circle storage c = _circles[id];
    if (msg.sender != c.organiser) revert NotOrganiser();
    if (c.state != CircleState.Open) revert WrongState(c.state);
    if (block.timestamp <= c.joinUntil) revert TooEarly();
    if (keccak256(abi.encode(seed)) != c.seedHash) revert BadSeed();
    uint256 n = _members[id].length;
    if (n < MIN_MEMBERS) revert TooEarly();
    if (c.organiserPays) usdc.safeTransferFrom(msg.sender, address(this), uint256(c.budget) * n);
    c.randomness = keccak256(abi.encode(seed, blockhash(block.number - 1), id));
    c.state = CircleState.Drawn;
    emit Drawn(id, c.randomness, n);
  }

  /// @notice A circle that never reached three members (or whose organiser never drew) refunds every paid budget,
  /// a week after the reveal day; anyone can call it.
  function cancelCircle(uint256 id) external nonReentrant {
    Circle storage c = _circles[id];
    if (c.state != CircleState.Open) revert WrongState(c.state);
    if (block.timestamp <= c.revealAt + 7 days && !(block.timestamp > c.joinUntil && _members[id].length < MIN_MEMBERS)) revert TooEarly();
    c.state = CircleState.Unwrapped;
    if (!c.organiserPays) {
      address[] storage m = _members[id];
      for (uint256 i; i < m.length; ++i) usdc.safeTransfer(m[i], c.budget);
    }
    emit CircleCancelled(id);
  }

  /// @notice The giftee of `santa` (after the draw): members are shuffled with the randomness and each gives to the
  /// next in that order, one cycle, so nobody draws themself.
  function gifteeOf(uint256 id, address santa) public view returns (address) {
    Circle storage c = _circles[id];
    if (c.state == CircleState.None || c.state == CircleState.Open) revert WrongState(c.state);
    address[] memory order = _shuffled(id, c.randomness);
    for (uint256 i; i < order.length; ++i) if (order[i] == santa) return order[(i + 1) % order.length];
    revert NotMember();
  }

  /// @notice A Santa seals their pick: keccak256(abi.encode(token, salt, santa, id)). Token = USDC or a stock.
  function commitPick(uint256 id, bytes32 pickHash) external {
    Circle storage c = _circles[id];
    if (c.state != CircleState.Drawn) revert WrongState(c.state);
    if (!member[id][msg.sender].joined) revert NotMember();
    if (block.timestamp >= c.revealAt) revert TooLate();
    member[id][msg.sender].pickHash = pickHash;
    emit PickCommitted(id, msg.sender);
  }

  /// @notice Opens the sealed pick, any time before the circle is unwrapped (the app does it on reveal day).
  function revealPick(uint256 id, address token, bytes32 salt) external {
    Circle storage c = _circles[id];
    if (c.state != CircleState.Drawn) revert WrongState(c.state);
    Member storage m = member[id][msg.sender];
    if (!m.joined) revert NotMember();
    if (m.pickHash == bytes32(0) || keccak256(abi.encode(token, salt, msg.sender, id)) != m.pickHash) revert BadPick();
    m.pick = token;
    m.picked = true;
    emit PickRevealed(id, msg.sender, token);
  }

  /// @notice A giftee who can't hold stocks (a US person) or just wants cash receives USDC whatever was picked.
  function setWantsUsdc(uint256 id, bool wants) external {
    Circle storage c = _circles[id];
    if (c.state == CircleState.Unwrapped) revert WrongState(c.state);
    if (!member[id][msg.sender].joined) revert NotMember();
    member[id][msg.sender].wantsUsdc = wants;
  }

  /// @notice Reveal day: every Santa's budget becomes their pick and lands with their giftee in one transaction.
  /// A pick that wasn't revealed, a giftee who wants USDC, a stale or paused price or no maker liquidity: the giftee
  /// gets the USDC budget instead.
  function unwrap(uint256 id) external nonReentrant {
    Circle storage c = _circles[id];
    if (c.state != CircleState.Drawn) revert WrongState(c.state);
    if (block.timestamp < c.revealAt) revert TooEarly();
    c.state = CircleState.Unwrapped;
    address[] memory order = _shuffled(id, c.randomness);
    uint256 n = order.length;
    for (uint256 i; i < n; ++i) {
      address santa = order[i];
      address giftee = order[(i + 1) % n];
      Member storage s = member[id][santa];
      address token = (!s.picked || member[id][giftee].wantsUsdc) ? address(usdc) : s.pick;
      (address got, uint256 amount) = _deliver(token, c.budget, giftee);
      emit Delivered(id, santa, giftee, got, amount);
    }
  }

  function circle(uint256 id) external view returns (Circle memory c, address[] memory members) {
    return (_circles[id], _members[id]);
  }

  /// @dev Buys `token` for at most `budget` USDC through the Aqua makers and sends it with the change; USDC otherwise.
  function _deliver(address token, uint256 budget, address to) internal returns (address, uint256) {
    if (token != address(usdc) && address(liquidity) != address(0) && address(oracle) != address(0)) {
      // The buy runs in a try so a stale price or no liquidity falls back to USDC. Without this check a wallet's gas
      // estimate would only cover the fallback (estimation stops at the least gas that succeeds), and every stock
      // pick would quietly arrive as USDC. So a stock delivery needs BUY_GAS up front, and the buy gets exactly that.
      if (gasleft() < BUY_GAS + 60_000) revert NeedMoreGas();
      try this.buyForGift{gas: BUY_GAS}(token, budget, to) returns (uint256 assetOut, uint256 usdcIn) {
        if (budget > usdcIn) usdc.safeTransfer(to, budget - usdcIn);
        return (token, assetOut);
      } catch {}
    }
    usdc.safeTransfer(to, budget);
    return (address(usdc), budget);
  }

  /// @notice Internal step of `unwrap`, external only so a failed buy can fall back to USDC (try/catch).
  function buyForGift(address token, uint256 budget, address to) external returns (uint256 assetOut, uint256 usdcIn) {
    if (msg.sender != address(this)) revert NotOrganiser();
    uint256 usd8 = oracle.price(token).usd8; // reverts on a stale, paused or unsupported price
    assetOut = (budget * 1e10) / usd8; // 6-dec USDC -> 8-dec stock at the Chainlink price
    for (uint256 k; k < 6; ++k) {
      (, uint256 need) = liquidity.bestAskForAsset(token, assetOut);
      if (need <= budget) break;
      assetOut = (assetOut * 97) / 100;
    }
    usdc.forceApprove(address(liquidity), budget);
    (usdcIn,) = liquidity.buyFromMakers(token, assetOut, budget, to);
    usdc.forceApprove(address(liquidity), 0);
  }

  function _shuffled(uint256 id, bytes32 r) internal view returns (address[] memory order) {
    address[] storage m = _members[id];
    uint256 n = m.length;
    order = new address[](n);
    for (uint256 i; i < n; ++i) order[i] = m[i];
    for (uint256 i = n - 1; i > 0; --i) {
      uint256 j = uint256(keccak256(abi.encode(r, i))) % (i + 1);
      (order[i], order[j]) = (order[j], order[i]);
    }
  }
}
