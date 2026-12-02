// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

contract Crowdfunding is ReentrancyGuard {
    enum State { Funding, Failed, Active, Settling, Closed }
    enum Decision { Pending, Approved, Rejected, Cancelled }

    enum ExitDecision { Pending, Approved, Rejected, Superseded }
    struct Termination {
        address proposer;
        string reason;
        uint64 createdAt;
        uint64 deadline;
        uint256 yesWeight;
        uint256 noWeight;
        ExitDecision decision;
    }

    struct Terms {
        uint16 participation;
        uint16 majority;
        uint16 absoluteYes;
    }

    struct Project {
        string name;
        string description;
        uint128 target;
        uint64 fundingDeadline;
        uint64 usageDeadline;
        Terms terms;
    }

    struct Proposal {
        string purpose;
        uint256 amount;
        address recipient;
        uint64 createdAt;
        uint64 deadline;
        uint256 yesWeight;
        uint256 noWeight;
        Decision decision;
        bool paid;
    }

    error InvalidParameters();
    error WrongState();
    error Unauthorized();
    error AlreadyVoted();
    error InvalidProposal();
    error DeadlineViolation();
    error InsufficientBudget(uint256 available);
    error FundingCap(uint256 remaining);
    error PendingProposals();
    error NothingToClaim();
    error TransferFailed();

    event Contributed(address indexed contributor, uint256 amount);
    event FundingFinalized(bool successful, uint256 raised);
    event ProposalCreated(uint256 indexed id, address indexed recipient, uint256 amount, uint64 deadline);
    event Voted(uint256 indexed id, address indexed voter, bool support, uint256 weight);
    event ProposalCancelled(uint256 indexed id, uint256 amount);
    event ProposalSettled(uint256 indexed id, bool approved, uint256 amount);
    event PaymentClaimed(uint256 indexed id, address indexed recipient, uint256 amount);
    event ProjectEnding();
    event ProjectClosed(uint256 refundPool);
    event RefundClaimed(address indexed contributor, uint256 amount);

    error TerminationPending();
    error TerminationCooldown(uint256 nextAt);
    event TerminationCreated(uint256 indexed id, address indexed proposer, uint64 deadline);
    event TerminationVoted(uint256 indexed id, address indexed voter, bool support, uint256 weight);
    event TerminationSettled(uint256 indexed id, ExitDecision decision);

    uint256 public constant TERMINATION_DURATION = 1 days;
    uint256 public constant TERMINATION_COOLDOWN = 1 days;
    uint256 public activeTermination; // ID + 1; zero means none
    uint256 public nextTerminationAt;
    Termination[] private terminations;
    mapping(uint256 => mapping(address => uint8)) public terminationBallot;

    uint256 private constant BPS = 10_000;
    address public immutable creator;
    Project private details;
    State private storedState;
    uint256 public totalRaised;
    uint256 public availableBudget;
    uint256 public reservedBudget;
    uint256 public payableBudget;
    uint256 public paidBudget;
    uint256 public refundPool;
    uint256 public refunded;
    uint256 public pendingCount;
    Proposal[] private proposals;

    mapping(address => uint256) public contribution;
    // 0 未投票，1 赞成，2 反对。
    mapping(uint256 => mapping(address => uint8)) public ballot;
    mapping(address => uint256) public claimablePayment;
    mapping(address => bool) public refundClaimed;

    constructor(address owner, Project memory project) {
        if (
            owner == address(0) || bytes(project.name).length == 0 ||
            bytes(project.description).length == 0 || project.target == 0 ||
            project.fundingDeadline <= block.timestamp || project.usageDeadline <= project.fundingDeadline ||
            project.terms.participation == 0 || project.terms.participation > BPS ||
            project.terms.majority == 0 || project.terms.majority >= BPS ||
            project.terms.absoluteYes == 0 || project.terms.absoluteYes > BPS
        ) revert InvalidParameters();
        creator = owner;
        details = project;
    }

    modifier onlyCreator() {
        if (msg.sender != creator) revert Unauthorized();
        _;
    }

    function projectInfo() external view returns (Project memory) {
        return details;
    }

    function state() public view returns (State) {
        if (storedState == State.Funding && block.timestamp >= details.fundingDeadline) return State.Failed;
        if (storedState == State.Active && block.timestamp >= details.usageDeadline) return State.Settling;
        return storedState;
    }

    function proposalCount() external view returns (uint256) {
        return proposals.length;
    }

    function proposal(uint256 id) external view returns (Proposal memory) {
        return _proposal(id);
    }

    function contribute() external payable {
        if (state() != State.Funding) revert WrongState();
        if (msg.value == 0) revert InvalidParameters();
        uint256 remaining = details.target - totalRaised;
        if (msg.value > remaining) revert FundingCap(remaining);
        totalRaised += msg.value;
        contribution[msg.sender] += msg.value;
        emit Contributed(msg.sender, msg.value);
        if (totalRaised == details.target) {
            storedState = State.Active;
            availableBudget = totalRaised;
            emit FundingFinalized(true, totalRaised);
        }
    }

    function finalizeFunding() external {
        if (storedState != State.Funding || state() != State.Failed) revert WrongState();
        storedState = State.Failed;
        emit FundingFinalized(false, totalRaised);
    }

    function createProposal(string calldata purpose, uint256 amount, address recipient, uint64 duration)
        external onlyCreator returns (uint256 id)
    {
        if (state() != State.Active) revert WrongState();
        if (bytes(purpose).length == 0 || amount == 0 || recipient == address(0) || recipient == address(this)) {
            revert InvalidParameters();
        }
        if (duration < 1 days || duration > 7 days || block.timestamp + duration > details.usageDeadline) {
            revert DeadlineViolation();
        }
        if (amount > availableBudget) revert InsufficientBudget(availableBudget);
        // 提交时预留预算，后续申请只能使用扣除预留后的可用余额。
        availableBudget -= amount;
        reservedBudget += amount;
        pendingCount++;
        id = proposals.length;
        uint64 deadline = uint64(block.timestamp) + duration;
        proposals.push(Proposal(purpose, amount, recipient, uint64(block.timestamp), deadline, 0, 0, Decision.Pending, false));
        emit ProposalCreated(id, recipient, amount, deadline);
    }

    function cancelProposal(uint256 id) external onlyCreator {
        Proposal storage item = _pending(id);
        if (block.timestamp >= item.deadline) revert DeadlineViolation();
        item.decision = Decision.Cancelled;
        pendingCount--;
        reservedBudget -= item.amount;
        availableBudget += item.amount;
        emit ProposalCancelled(id, item.amount);
    }

    function vote(uint256 id, bool support) external {
        Proposal storage item = _pending(id);
        if (block.timestamp >= item.deadline) revert DeadlineViolation();
        uint256 weight = contribution[msg.sender];
        if (weight == 0) revert Unauthorized();
        if (ballot[id][msg.sender] != 0) revert AlreadyVoted();
        ballot[id][msg.sender] = support ? 1 : 2;
        if (support) item.yesWeight += weight;
        else item.noWeight += weight;
        emit Voted(id, msg.sender, support, weight);
    }

    function thresholds(uint256 id) public view returns (bool participation, bool majority, bool absoluteYes) {
        Proposal storage item = _proposal(id);
        uint256 turnout = item.yesWeight + item.noWeight;
        Terms memory terms = details.terms;
        // 筹资上限为 uint128，乘以基点不会溢出。赞成率采用严格大于。
        return (
            turnout * BPS >= totalRaised * terms.participation,
            item.yesWeight * BPS > turnout * terms.majority,
            item.yesWeight * BPS >= totalRaised * terms.absoluteYes
        );
    }

    function settleProposal(uint256 id) external {
        Proposal storage item = _pending(id);
        if (block.timestamp < item.deadline) revert DeadlineViolation();
        (bool participation, bool majority, bool absoluteYes) = thresholds(id);
        bool approved = participation && majority && absoluteYes;
        pendingCount--;
        reservedBudget -= item.amount;
        if (approved) {
            item.decision = Decision.Approved;
            payableBudget += item.amount;
            claimablePayment[item.recipient] += item.amount;
        } else {
            item.decision = Decision.Rejected;
            availableBudget += item.amount;
        }
        emit ProposalSettled(id, approved, item.amount);
    }

    function claimPayment(uint256 id) external nonReentrant {
        Proposal storage item = _proposal(id);
        if (msg.sender != item.recipient) revert Unauthorized();
        if (item.decision != Decision.Approved || item.paid) revert NothingToClaim();
        // 先更新账目再转账。若转账失败，本次领取的全部状态变更回滚。
        item.paid = true;
        payableBudget -= item.amount;
        paidBudget += item.amount;
        claimablePayment[msg.sender] -= item.amount;
        _send(item.amount);
        emit PaymentClaimed(id, msg.sender, item.amount);
    }

    function terminationCount() external view returns (uint256) {
        return terminations.length;
    }

    function termination(uint256 id) external view returns (Termination memory) {
        return _termination(id);
    }

    function createTermination(string calldata reason) external returns (uint256 id) {
        if (state() != State.Active) revert WrongState();
        if (contribution[msg.sender] == 0) revert Unauthorized();
        if (activeTermination != 0) revert TerminationPending();
        if (block.timestamp < nextTerminationAt) revert TerminationCooldown(nextTerminationAt);
        if (bytes(reason).length == 0 || bytes(reason).length > 500) revert InvalidParameters();
        uint256 expiry = block.timestamp + TERMINATION_DURATION;
        if (expiry > details.usageDeadline) revert DeadlineViolation();
        id = terminations.length;
        terminations.push(Termination(msg.sender, reason, uint64(block.timestamp), uint64(expiry), 0, 0, ExitDecision.Pending));
        activeTermination = id + 1;
        nextTerminationAt = expiry + TERMINATION_COOLDOWN;
        emit TerminationCreated(id, msg.sender, uint64(expiry));
    }

    function voteTermination(uint256 id, bool support) external {
        Termination storage item = _pendingTermination(id);
        if (block.timestamp >= item.deadline) revert DeadlineViolation();
        if (state() != State.Active) revert WrongState();
        uint256 weight = contribution[msg.sender];
        if (weight == 0) revert Unauthorized();
        if (terminationBallot[id][msg.sender] != 0) revert AlreadyVoted();
        terminationBallot[id][msg.sender] = support ? 1 : 2;
        if (support) item.yesWeight += weight;
        else item.noWeight += weight;
        emit TerminationVoted(id, msg.sender, support, weight);
    }

    function settleTermination(uint256 id) external {
        _settleTermination(id);
    }

    function _settleTermination(uint256 id) private {
        Termination storage item = _pendingTermination(id);
        if (block.timestamp < item.deadline) revert DeadlineViolation();
        activeTermination = 0;
        bool approved = item.yesWeight * 3 >= totalRaised * 2;
        item.decision = approved ? ExitDecision.Approved : ExitDecision.Rejected;
        emit TerminationSettled(id, item.decision);
        if (approved && storedState == State.Active) _beginSettlement();
    }

    function _termination(uint256 id) private view returns (Termination storage item) {
        if (id >= terminations.length) revert InvalidProposal();
        return terminations[id];
    }

    function _pendingTermination(uint256 id) private view returns (Termination storage item) {
        item = _termination(id);
        if (item.decision != ExitDecision.Pending) revert WrongState();
    }

    function _beginSettlement() private {
        storedState = State.Settling;
        emit ProjectEnding();
    }

    function endProject() external {
        if (storedState != State.Active) revert WrongState();
        if (state() == State.Active && msg.sender != creator) revert Unauthorized();
        if (activeTermination != 0) {
            uint256 id = activeTermination - 1;
            Termination storage item = _termination(id);
            if (block.timestamp >= item.deadline) {
                _settleTermination(id);
            } else {
                item.decision = ExitDecision.Superseded;
                activeTermination = 0;
                emit TerminationSettled(id, item.decision);
            }
        }
        if (storedState == State.Active) _beginSettlement();
    }

    function finalizeProject() external {
        if (state() != State.Settling) revert WrongState();
        if (pendingCount != 0) revert PendingProposals();
        if (activeTermination != 0) _settleTermination(activeTermination - 1);
        if (storedState == State.Active) _beginSettlement();
        storedState = State.Closed;
        // 冻结可退余额。已批准待领取的拨款留在独立账目。
        refundPool = availableBudget;
        availableBudget = 0;
        emit ProjectClosed(refundPool);
    }

    function claimableRefund(address contributor) public view returns (uint256) {
        if (refundClaimed[contributor]) return 0;
        State current = state();
        if (current == State.Failed) return contribution[contributor];
        if (current == State.Closed) return Math.mulDiv(contribution[contributor], refundPool, totalRaised);
        return 0;
    }

    function remainingRefundBudget() external view returns (uint256) {
        State current = state();
        if (current == State.Failed) return totalRaised - refunded;
        if (current == State.Closed) return refundPool - refunded;
        return 0;
    }

    function claimRefund() external nonReentrant {
        uint256 amount = claimableRefund(msg.sender);
        if (amount == 0) revert NothingToClaim();
        refundClaimed[msg.sender] = true;
        refunded += amount;
        _send(amount);
        emit RefundClaimed(msg.sender, amount);
    }

    function _proposal(uint256 id) private view returns (Proposal storage item) {
        if (id >= proposals.length) revert InvalidProposal();
        return proposals[id];
    }

    function _pending(uint256 id) private view returns (Proposal storage item) {
        item = _proposal(id);
        if (item.decision != Decision.Pending) revert WrongState();
    }

    function _send(uint256 amount) private {
        (bool success, ) = payable(msg.sender).call{value: amount}("");
        if (!success) revert TransferFailed();
    }
}
