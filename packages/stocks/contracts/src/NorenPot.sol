// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Nivesh Gajengi
pragma solidity 0.8.28;

import {IERC20} from '@oz/token/ERC20/IERC20.sol';
import {SafeERC20} from '@oz/token/ERC20/utils/SafeERC20.sol';
import {ReentrancyGuard} from '@oz/utils/ReentrancyGuard.sol';

/// @title NorenPot: a group pot friends chip into, where every spend follows rules anyone can read on chain.
/// @notice One contract per pot. Its members, how many must approve a spend, how much one member may spend alone and how
/// long a proposal stays open are fixed at creation and public. A spend at or under the small-spend limit goes out at
/// once; a bigger one is a proposal that goes out when enough members approve it before it expires. Closing the pot is
/// a proposal too; after it closes, each member takes back a share of what is left, in proportion to what they put in.
contract NorenPot is ReentrancyGuard {
  using SafeERC20 for IERC20;

  uint256 public constant MAX_MEMBERS = 20;
  uint64 public constant MIN_TTL = 1 hours;
  uint64 public constant MAX_TTL = 30 days;

  struct Rules {
    uint8 approvalsNeeded; // k of n members, the proposer included
    uint128 smallSpendLimit; // one member alone may spend up to this (0 = every spend needs approvals)
    uint64 proposalTtl; // a proposal not approved within this is dead
  }

  struct Proposal {
    address proposer;
    address to; // address(0) = close the pot
    uint128 amount;
    uint64 createdAt;
    uint8 approvals;
    bool executed;
    bytes32 memo; // keccak of the reason, or a short reason packed in 32 bytes
  }

  IERC20 public immutable token;
  string public name;
  Rules internal _rules;
  address[] internal _members;
  mapping(address => bool) public isMember;
  mapping(address => uint256) public contributed;
  uint256 public totalContributed;
  uint256 public totalSpent;

  Proposal[] internal _proposals;
  mapping(uint256 => mapping(address => bool)) public approvedBy;

  bool public closed;
  uint256 public balanceAtClose;
  mapping(address => bool) public claimed;

  event ChippedIn(address indexed member, uint256 amount, uint256 total);
  event Spent(uint256 indexed proposalId, address indexed to, uint256 amount, bytes32 memo, bool alone);
  event Proposed(uint256 indexed proposalId, address indexed proposer, address indexed to, uint256 amount, bytes32 memo);
  event Approved(uint256 indexed proposalId, address indexed member, uint8 approvals);
  event Closed(uint256 indexed proposalId, uint256 balance);
  event Claimed(address indexed member, uint256 amount);

  error NotMember();
  error BadRules();
  error BadAmount();
  error PotClosed();
  error NotClosed();
  error UnknownProposal();
  error AlreadyApproved();
  error AlreadyExecuted();
  error Expired();
  error NeedsApprovals(uint8 have, uint8 need);
  error NotEnough(uint256 balance, uint256 amount);
  error AlreadyClaimed();

  modifier onlyMember() {
    if (!isMember[msg.sender]) revert NotMember();
    _;
  }

  constructor(IERC20 token_, string memory name_, address[] memory members_, uint8 approvalsNeeded, uint128 smallSpendLimit, uint64 proposalTtl) {
    uint256 n = members_.length;
    if (address(token_) == address(0) || n == 0 || n > MAX_MEMBERS) revert BadRules();
    if (approvalsNeeded == 0 || approvalsNeeded > n || proposalTtl < MIN_TTL || proposalTtl > MAX_TTL) revert BadRules();
    for (uint256 i; i < n; ++i) {
      address m = members_[i];
      if (m == address(0) || isMember[m]) revert BadRules();
      isMember[m] = true;
      _members.push(m);
    }
    token = token_;
    name = name_;
    _rules = Rules(approvalsNeeded, smallSpendLimit, proposalTtl);
  }

  // ---------------------------------------------------------------- money in

  /// @notice A member puts `amount` into the pot (approve this contract first).
  function chipIn(uint256 amount) external nonReentrant onlyMember {
    if (closed) revert PotClosed();
    if (amount == 0) revert BadAmount();
    uint256 before = token.balanceOf(address(this));
    token.safeTransferFrom(msg.sender, address(this), amount);
    if (token.balanceOf(address(this)) - before != amount) revert BadAmount();
    contributed[msg.sender] += amount;
    totalContributed += amount;
    emit ChippedIn(msg.sender, amount, contributed[msg.sender]);
  }

  // ---------------------------------------------------------------- money out

  /// @notice A member spends `amount` to `to`. At or under the small-spend limit (and with the money there) it goes out
  /// now; otherwise it becomes a proposal the proposer has already approved. Returns the proposal id.
  function spend(address to, uint128 amount, bytes32 memo) external nonReentrant onlyMember returns (uint256 id) {
    if (closed) revert PotClosed();
    if (to == address(0) || amount == 0) revert BadAmount();
    id = _proposals.length;
    _proposals.push(Proposal(msg.sender, to, amount, uint64(block.timestamp), 0, false, memo));
    if (amount <= _rules.smallSpendLimit) {
      _approve(id);
      _execute(id, true);
      return id;
    }
    emit Proposed(id, msg.sender, to, amount, memo);
    _approve(id);
    if (_proposals[id].approvals >= _rules.approvalsNeeded && amount <= _balance()) _execute(id, false);
  }

  /// @notice A member proposes closing the pot; it closes when enough members approve.
  function proposeClose() external nonReentrant onlyMember returns (uint256 id) {
    if (closed) revert PotClosed();
    id = _proposals.length;
    _proposals.push(Proposal(msg.sender, address(0), 0, uint64(block.timestamp), 0, false, bytes32('close')));
    emit Proposed(id, msg.sender, address(0), 0, bytes32('close'));
    _approve(id);
    if (_proposals[id].approvals >= _rules.approvalsNeeded) _execute(id, false);
  }

  /// @notice A member approves a proposal. It goes out as soon as it has enough approvals and the money is there.
  function approve(uint256 id) external nonReentrant onlyMember {
    if (closed) revert PotClosed();
    Proposal storage p = _live(id);
    if (approvedBy[id][msg.sender]) revert AlreadyApproved();
    _approve(id);
    if (p.approvals >= _rules.approvalsNeeded && (p.to == address(0) || p.amount <= _balance())) _execute(id, false);
  }

  /// @notice Anyone sends out an approved proposal that was waiting for money (someone chipped in since).
  function execute(uint256 id) external nonReentrant {
    if (closed) revert PotClosed();
    Proposal storage p = _live(id);
    if (p.approvals < _rules.approvalsNeeded) revert NeedsApprovals(p.approvals, _rules.approvalsNeeded);
    if (p.to != address(0) && p.amount > _balance()) revert NotEnough(_balance(), p.amount);
    _execute(id, false);
  }

  /// @notice After the pot closes, each member takes back balance-at-close × their share of everything chipped in.
  function claim() external nonReentrant onlyMember returns (uint256 amount) {
    if (!closed) revert NotClosed();
    if (claimed[msg.sender]) revert AlreadyClaimed();
    claimed[msg.sender] = true;
    amount = totalContributed == 0 ? 0 : (balanceAtClose * contributed[msg.sender]) / totalContributed;
    if (amount > 0) token.safeTransfer(msg.sender, amount);
    emit Claimed(msg.sender, amount);
  }

  // ---------------------------------------------------------------- views

  function rules() external view returns (Rules memory) {
    return _rules;
  }

  function members() external view returns (address[] memory) {
    return _members;
  }

  function proposalCount() external view returns (uint256) {
    return _proposals.length;
  }

  function proposal(uint256 id) external view returns (Proposal memory) {
    if (id >= _proposals.length) revert UnknownProposal();
    return _proposals[id];
  }

  /// @notice True when the proposal can still collect approvals (not executed, not expired, pot open).
  function isLive(uint256 id) public view returns (bool) {
    if (id >= _proposals.length || closed) return false;
    Proposal storage p = _proposals[id];
    return !p.executed && block.timestamp <= p.createdAt + _rules.proposalTtl;
  }

  function balance() external view returns (uint256) {
    return _balance();
  }

  // ---------------------------------------------------------------- internal

  function _balance() internal view returns (uint256) {
    return token.balanceOf(address(this));
  }

  function _live(uint256 id) internal view returns (Proposal storage p) {
    if (id >= _proposals.length) revert UnknownProposal();
    p = _proposals[id];
    if (p.executed) revert AlreadyExecuted();
    if (block.timestamp > p.createdAt + _rules.proposalTtl) revert Expired();
  }

  function _approve(uint256 id) internal {
    approvedBy[id][msg.sender] = true;
    uint8 a = ++_proposals[id].approvals;
    emit Approved(id, msg.sender, a);
  }

  function _execute(uint256 id, bool alone) internal {
    Proposal storage p = _proposals[id];
    p.executed = true;
    if (p.to == address(0)) {
      closed = true;
      balanceAtClose = _balance();
      emit Closed(id, balanceAtClose);
      return;
    }
    uint256 bal = _balance();
    if (p.amount > bal) revert NotEnough(bal, p.amount);
    totalSpent += p.amount;
    token.safeTransfer(p.to, p.amount);
    emit Spent(id, p.to, p.amount, p.memo, alone);
  }
}

/// @title NorenPotFactory: creates one NorenPot per group, in USDC on Base, and lists each member's pots.
contract NorenPotFactory {
  IERC20 public immutable usdc;
  address[] internal _pots;
  mapping(address => address[]) internal _potsOf;
  mapping(address => bool) public isPot;

  event PotCreated(address indexed pot, address indexed creator, string name, uint256 members, uint8 approvalsNeeded, uint128 smallSpendLimit, uint64 proposalTtl);

  constructor(IERC20 usdc_) {
    usdc = usdc_;
  }

  function createPot(string calldata name, address[] calldata members, uint8 approvalsNeeded, uint128 smallSpendLimit, uint64 proposalTtl)
    external
    returns (NorenPot pot)
  {
    pot = new NorenPot(usdc, name, members, approvalsNeeded, smallSpendLimit, proposalTtl);
    _pots.push(address(pot));
    isPot[address(pot)] = true;
    for (uint256 i; i < members.length; ++i) _potsOf[members[i]].push(address(pot));
    emit PotCreated(address(pot), msg.sender, name, members.length, approvalsNeeded, smallSpendLimit, proposalTtl);
  }

  function potsOf(address member) external view returns (address[] memory) {
    return _potsOf[member];
  }

  function potCount() external view returns (uint256) {
    return _pots.length;
  }
}
