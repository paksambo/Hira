// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import { IHiraEscrowVault } from "./interfaces/IHiraEscrowVault.sol";

/**
 * @title HiraEscrowVault
 * @notice Non-custodial, immutable singleton multi-milestone escrow vault for Hira.
 *
 * Security guarantees:
 * - No upgradeability proxy and no admin withdrawal of user escrow funds.
 * - Guardian pause ONLY halts creation of new escrows; active escrows can always
 *   be funded, delivered, approved, auto-released, refunded, disputed, and claimed.
 * - All fee rates and the arbiter address are snapshotted per escrow at creation time.
 * - Strict solvency accounting verified against fee-on-transfer tokens.
 * - Pull-over-push fallback (_payoutOrCredit) prevents a blacklisted stablecoin
 *   recipient from grieving or blocking counterparty payouts during split settlements.
 */
contract HiraEscrowVault is IHiraEscrowVault, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint16 public constant BPS_DENOMINATOR = 10_000;
    uint16 public constant MAX_PLATFORM_FEE_BPS = 300; // 3.0% immutable ceiling
    uint16 public constant MAX_ARBITER_FEE_BPS = 500; // 5.0% immutable ceiling
    uint32 public constant MIN_REVIEW_WINDOW = 5 minutes;
    uint32 public constant MAX_REVIEW_WINDOW = 30 days;
    uint32 public constant MIN_DISPUTE_RESPONSE_WINDOW = 5 minutes;
    uint32 public constant MAX_DISPUTE_RESPONSE_WINDOW = 30 days;
    uint32 public constant ABANDONED_GRACE_PERIOD = 7 days;
    uint32 public constant ARBITER_TIMEOUT = 60 days;
    uint8 public constant MAX_MILESTONES = 10;
    uint8 public constant MAX_REVISIONS_CAP = 5;

    uint8 private constant RESOLUTION_MUTUAL = 1;
    uint8 private constant RESOLUTION_ARBITER = 2;
    uint8 private constant RESOLUTION_TIMEOUT = 3;

    address public owner;
    address public pendingOwner;
    address public guardian;
    address public treasury;
    address public defaultArbiter;

    uint16 public defaultPlatformFeeBps;
    uint16 public defaultArbiterFeeBps;
    bool public creationsPaused;

    mapping(bytes32 => EscrowData) private _escrows;
    mapping(bytes32 => mapping(uint8 => MilestoneData)) private _milestones;
    mapping(bytes32 => mapping(uint8 => DisputeData)) private _disputes;

    // Accounting ledgers per ERC-20 token
    mapping(address => uint256) public totalLocked;
    mapping(address => uint256) public totalClaimable;
    mapping(address => uint256) public accruedFees;
    mapping(address => mapping(address => uint256)) public claimableBalances;

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier onlyGuardianOrOwner() {
        if (msg.sender != guardian && msg.sender != owner) revert Unauthorized();
        _;
    }

    constructor(
        address initialOwner,
        address initialGuardian,
        address initialTreasury,
        address initialDefaultArbiter,
        uint16 initialPlatformFeeBps,
        uint16 initialArbiterFeeBps
    ) {
        if (
            initialOwner == address(0) ||
            initialGuardian == address(0) ||
            initialTreasury == address(0) ||
            initialDefaultArbiter == address(0)
        ) {
            revert InvalidAddress();
        }
        if (
            initialPlatformFeeBps > MAX_PLATFORM_FEE_BPS ||
            initialArbiterFeeBps > MAX_ARBITER_FEE_BPS
        ) {
            revert InvalidFeeBps();
        }

        owner = initialOwner;
        guardian = initialGuardian;
        treasury = initialTreasury;
        defaultArbiter = initialDefaultArbiter;
        defaultPlatformFeeBps = initialPlatformFeeBps;
        defaultArbiterFeeBps = initialArbiterFeeBps;
    }

    // -------------------------------------------------------------------------
    // Core Escrow Lifecycle
    // -------------------------------------------------------------------------

    function createEscrow(
        CreateEscrowParams calldata params
    ) external nonReentrant returns (bytes32 escrowId) {
        if (creationsPaused) revert CreationsPaused();
        if (params.payee == address(0) || params.token == address(0)) {
            revert InvalidAddress();
        }
        if (params.payee == msg.sender) revert SamePayerAndPayee();
        if (
            params.reviewWindowSeconds < MIN_REVIEW_WINDOW ||
            params.reviewWindowSeconds > MAX_REVIEW_WINDOW
        ) {
            revert InvalidWindow();
        }
        if (
            params.disputeResponseWindowSeconds < MIN_DISPUTE_RESPONSE_WINDOW ||
            params.disputeResponseWindowSeconds > MAX_DISPUTE_RESPONSE_WINDOW
        ) {
            revert InvalidWindow();
        }
        if (params.maxRevisions > MAX_REVISIONS_CAP) revert InvalidMaxRevisions();

        uint256 count = params.milestoneAmounts.length;
        if (
            count == 0 ||
            count > MAX_MILESTONES ||
            params.milestoneDueDates.length != count
        ) {
            revert InvalidMilestones();
        }

        escrowId = keccak256(
            abi.encode(block.chainid, msg.sender, params.payee, params.salt)
        );
        if (_escrows[escrowId].status != EscrowStatus.NONE) {
            revert EscrowAlreadyExists();
        }

        uint256 totalAmount = 0;
        for (uint256 i = 0; i < count; i++) {
            uint256 amt = params.milestoneAmounts[i];
            if (amt == 0) revert InvalidMilestones();
            uint64 dueAt = params.milestoneDueDates[i];
            if (dueAt != 0 && dueAt <= uint64(block.timestamp)) {
                revert InvalidWindow();
            }
            totalAmount += amt;
            _milestones[escrowId][uint8(i)] = MilestoneData({
                amount: amt,
                dueAt: dueAt,
                submittedAt: 0,
                reviewDeadline: 0,
                revisionCount: 0,
                status: MilestoneStatus.UNFUNDED,
                deliverableHash: bytes32(0)
            });
        }

        uint16 snapPlatformFee = defaultPlatformFeeBps;
        uint16 snapArbiterFee = defaultArbiterFeeBps;
        address snapArbiter = defaultArbiter;

        _escrows[escrowId] = EscrowData({
            payer: msg.sender,
            payee: params.payee,
            arbiter: snapArbiter,
            token: params.token,
            fundingMode: params.fundingMode,
            status: EscrowStatus.CREATED,
            platformFeeBps: snapPlatformFee,
            arbiterFeeBps: snapArbiterFee,
            reviewWindowSeconds: params.reviewWindowSeconds,
            disputeResponseWindowSeconds: params.disputeResponseWindowSeconds,
            maxRevisions: params.maxRevisions,
            milestoneCount: uint8(count),
            settledMilestoneCount: 0,
            createdAt: uint64(block.timestamp),
            contractSpecHash: params.contractSpecHash,
            totalAmount: totalAmount,
            fundedAmount: 0,
            releasedAmount: 0,
            refundedAmount: 0
        });

        emit EscrowCreated(
            escrowId,
            msg.sender,
            params.payee,
            snapArbiter,
            params.token,
            params.fundingMode,
            totalAmount,
            uint8(count),
            snapPlatformFee,
            snapArbiterFee,
            params.reviewWindowSeconds,
            params.disputeResponseWindowSeconds,
            params.maxRevisions,
            params.contractSpecHash
        );
    }

    /**
     * @notice Funds one or more UNFUNDED milestones. Intentionally permissionless so
     *         both the payer and trusted bridge adapters (e.g., HiraEscrowLifiReceiver)
     *         can lock exact funds into the escrow.
     */
    function fundMilestones(
        bytes32 escrowId,
        uint8[] calldata milestoneIndexes
    ) external nonReentrant {
        EscrowData storage escrow = _escrows[escrowId];
        if (escrow.status == EscrowStatus.NONE) revert EscrowNotFound();
        if (
            escrow.status != EscrowStatus.CREATED &&
            escrow.status != EscrowStatus.ACTIVE
        ) {
            revert EscrowNotActive();
        }

        uint256 len = milestoneIndexes.length;
        if (len == 0) revert InvalidMilestones();
        if (
            escrow.fundingMode == FundingMode.UPFRONT_FULL &&
            len != escrow.milestoneCount
        ) {
            revert UpfrontMustFundAllMilestones();
        }

        uint256 totalToPull = 0;
        for (uint256 i = 0; i < len; i++) {
            uint8 idx = milestoneIndexes[i];
            if (idx >= escrow.milestoneCount) revert MilestoneOutOfBounds();
            MilestoneData storage m = _milestones[escrowId][idx];
            if (m.status != MilestoneStatus.UNFUNDED) {
                revert MilestoneNotUnfunded();
            }
            m.status = MilestoneStatus.FUNDED;
            totalToPull += m.amount;
        }

        escrow.fundedAmount += totalToPull;
        if (escrow.status == EscrowStatus.CREATED) {
            escrow.status = EscrowStatus.ACTIVE;
        }
        totalLocked[escrow.token] += totalToPull;

        IERC20 token = IERC20(escrow.token);
        uint256 balBefore = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), totalToPull);
        uint256 balAfter = token.balanceOf(address(this));
        if (balAfter - balBefore != totalToPull) {
            revert FeeOnTransferNotSupported();
        }

        for (uint256 i = 0; i < len; i++) {
            uint8 idx = milestoneIndexes[i];
            emit MilestoneFunded(
                escrowId,
                idx,
                msg.sender,
                _milestones[escrowId][idx].amount
            );
        }
    }

    /**
     * @notice Cancels an escrow that has not received any funds yet.
     */
    function cancelUnfundedEscrow(bytes32 escrowId) external nonReentrant {
        EscrowData storage escrow = _escrows[escrowId];
        if (escrow.status == EscrowStatus.NONE) revert EscrowNotFound();
        if (msg.sender != escrow.payer && msg.sender != escrow.payee) {
            revert Unauthorized();
        }
        if (escrow.status != EscrowStatus.CREATED || escrow.fundedAmount != 0) {
            revert EscrowNotCancellable();
        }

        escrow.status = EscrowStatus.CANCELLED;
        for (uint8 i = 0; i < escrow.milestoneCount; i++) {
            _milestones[escrowId][i].status = MilestoneStatus.REFUNDED;
        }

        emit EscrowCancelled(escrowId, msg.sender);
    }

    /**
     * @notice Cancels a single UNFUNDED milestone on an ACTIVE sequential escrow so the
     *         contract can cleanly reach COMPLETED if parties stop after earlier milestones.
     */
    function cancelUnfundedMilestone(
        bytes32 escrowId,
        uint8 milestoneIndex
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payer && msg.sender != escrow.payee) {
            revert Unauthorized();
        }
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (m.status != MilestoneStatus.UNFUNDED) revert MilestoneNotUnfunded();

        m.status = MilestoneStatus.REFUNDED;
        escrow.settledMilestoneCount += 1;

        emit MilestoneCancelled(escrowId, milestoneIndex, msg.sender);
        _checkAndCompleteEscrow(escrowId, escrow);
    }

    // -------------------------------------------------------------------------
    // Deliverable, Review Window & Revision Loop
    // -------------------------------------------------------------------------

    function submitDeliverable(
        bytes32 escrowId,
        uint8 milestoneIndex,
        bytes32 deliverableHash
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payee) revert Unauthorized();
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (
            m.status != MilestoneStatus.FUNDED &&
            m.status != MilestoneStatus.REVISION_REQUESTED
        ) {
            revert MilestoneNotFunded();
        }

        uint64 nowTs = uint64(block.timestamp);
        uint64 deadline = nowTs + escrow.reviewWindowSeconds;

        m.status = MilestoneStatus.DELIVERED;
        m.deliverableHash = deliverableHash;
        m.submittedAt = nowTs;
        m.reviewDeadline = deadline;

        emit DeliverableSubmitted(
            escrowId,
            milestoneIndex,
            msg.sender,
            deliverableHash,
            deadline
        );
    }

    function requestRevision(
        bytes32 escrowId,
        uint8 milestoneIndex,
        bytes32 reasonHash
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payer) revert Unauthorized();
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (m.status != MilestoneStatus.DELIVERED) revert MilestoneNotDelivered();
        if (uint64(block.timestamp) >= m.reviewDeadline) {
            revert ReviewWindowElapsed();
        }
        if (m.revisionCount >= escrow.maxRevisions) {
            revert MaxRevisionsExceeded();
        }

        m.revisionCount += 1;
        m.status = MilestoneStatus.REVISION_REQUESTED;
        m.reviewDeadline = 0;

        emit RevisionRequested(
            escrowId,
            milestoneIndex,
            msg.sender,
            m.revisionCount,
            reasonHash
        );
    }

    function approveMilestone(
        bytes32 escrowId,
        uint8 milestoneIndex
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payer) revert Unauthorized();
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (
            m.status != MilestoneStatus.FUNDED &&
            m.status != MilestoneStatus.DELIVERED &&
            m.status != MilestoneStatus.REVISION_REQUESTED
        ) {
            revert MilestoneNotFunded();
        }

        _releaseMilestone(escrowId, escrow, milestoneIndex, m, false);
    }

    /**
     * @notice Permissionless auto-release trigger once the client's review window expires.
     *         Funds always settle to escrow.payee regardless of who invokes this function.
     */
    function claimAutoRelease(
        bytes32 escrowId,
        uint8 milestoneIndex
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (m.status != MilestoneStatus.DELIVERED) revert MilestoneNotDelivered();
        if (uint64(block.timestamp) < m.reviewDeadline) {
            revert ReviewWindowNotElapsed();
        }

        _releaseMilestone(escrowId, escrow, milestoneIndex, m, true);
    }

    /**
     * @notice Allows payer to reclaim funds (0% fee) if milestone had an explicit dueAt
     *         and talent never delivered past dueAt + ABANDONED_GRACE_PERIOD.
     */
    function claimAbandonedRefund(
        bytes32 escrowId,
        uint8 milestoneIndex
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payer) revert Unauthorized();
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (m.status != MilestoneStatus.FUNDED) revert MilestoneNotFunded();
        if (m.dueAt == 0) revert DueDateNotConfigured();
        if (uint64(block.timestamp) < m.dueAt + ABANDONED_GRACE_PERIOD) {
            revert AbandonmentGraceNotElapsed();
        }

        uint256 amount = m.amount;
        m.status = MilestoneStatus.REFUNDED;
        totalLocked[escrow.token] -= amount;
        escrow.refundedAmount += amount;
        escrow.settledMilestoneCount += 1;

        _payoutOrCredit(IERC20(escrow.token), escrow.payer, amount);

        emit MilestoneRefunded(escrowId, milestoneIndex, msg.sender, amount, true);
        _checkAndCompleteEscrow(escrowId, escrow);
    }

    // -------------------------------------------------------------------------
    // Multi-Tier Hybrid Arbitration (Tier 1 Mutual Split -> Tier 2 Arbiter)
    // -------------------------------------------------------------------------

    function openDispute(
        bytes32 escrowId,
        uint8 milestoneIndex,
        bytes32 reasonHash
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payer && msg.sender != escrow.payee) {
            revert Unauthorized();
        }
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (
            m.status != MilestoneStatus.FUNDED &&
            m.status != MilestoneStatus.DELIVERED &&
            m.status != MilestoneStatus.REVISION_REQUESTED
        ) {
            revert MilestoneNotDisputable();
        }

        m.status = MilestoneStatus.DISPUTED;
        m.reviewDeadline = 0;

        DisputeData storage d = _disputes[escrowId][milestoneIndex];
        d.openedBy = msg.sender;
        d.openedAt = uint64(block.timestamp);
        d.escalatedAt = 0;
        d.escalated = false;
        d.reasonHash = reasonHash;
        d.splitProposer = address(0);
        d.proposedPayeeBps = 0;
        d.splitProposalNonce = 0;
        d.rulingHash = bytes32(0);
        d.finalPayeeBps = 0;

        emit DisputeOpened(escrowId, milestoneIndex, msg.sender, reasonHash);
    }

    function proposeMutualSplit(
        bytes32 escrowId,
        uint8 milestoneIndex,
        uint16 payeeBps
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payer && msg.sender != escrow.payee) {
            revert Unauthorized();
        }
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();
        if (payeeBps > BPS_DENOMINATOR) revert InvalidSplitBps();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (m.status != MilestoneStatus.DISPUTED) revert MilestoneNotDisputed();

        DisputeData storage d = _disputes[escrowId][milestoneIndex];
        d.splitProposer = msg.sender;
        d.proposedPayeeBps = payeeBps;
        d.splitProposalNonce += 1;

        emit MutualSplitProposed(
            escrowId,
            milestoneIndex,
            msg.sender,
            payeeBps,
            d.splitProposalNonce
        );
    }

    function acceptMutualSplit(
        bytes32 escrowId,
        uint8 milestoneIndex,
        uint16 expectedPayeeBps,
        uint32 expectedNonce
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payer && msg.sender != escrow.payee) {
            revert Unauthorized();
        }
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (m.status != MilestoneStatus.DISPUTED) revert MilestoneNotDisputed();

        DisputeData storage d = _disputes[escrowId][milestoneIndex];
        if (d.splitProposer == address(0) || d.splitProposer == msg.sender) {
            revert CannotAcceptOwnProposal();
        }
        if (
            d.proposedPayeeBps != expectedPayeeBps ||
            d.splitProposalNonce != expectedNonce
        ) {
            revert SplitProposalMismatch();
        }

        uint256 amount = m.amount;
        uint256 payeeGross = (amount * expectedPayeeBps) / BPS_DENOMINATOR;
        uint256 platformFee = (payeeGross * escrow.platformFeeBps) / BPS_DENOMINATOR;
        uint256 payeeNet = payeeGross - platformFee;
        uint256 payerRefund = amount - payeeGross;

        m.status = MilestoneStatus.SPLIT_SETTLED;
        d.finalPayeeBps = expectedPayeeBps;

        totalLocked[escrow.token] -= amount;
        accruedFees[escrow.token] += platformFee;
        escrow.releasedAmount += payeeGross;
        escrow.refundedAmount += payerRefund;
        escrow.settledMilestoneCount += 1;

        IERC20 token = IERC20(escrow.token);
        _payoutOrCredit(token, escrow.payee, payeeNet);
        _payoutOrCredit(token, escrow.payer, payerRefund);

        emit DisputeResolved(
            escrowId,
            milestoneIndex,
            msg.sender,
            expectedPayeeBps,
            payeeNet,
            payerRefund,
            platformFee,
            0,
            RESOLUTION_MUTUAL,
            bytes32(0)
        );
        _checkAndCompleteEscrow(escrowId, escrow);
    }

    function escalateToArbiter(
        bytes32 escrowId,
        uint8 milestoneIndex
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payer && msg.sender != escrow.payee) {
            revert Unauthorized();
        }
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (m.status != MilestoneStatus.DISPUTED) revert MilestoneNotDisputed();

        DisputeData storage d = _disputes[escrowId][milestoneIndex];
        if (d.escalated) revert AlreadyEscalated();

        uint64 nowTs = uint64(block.timestamp);
        d.escalated = true;
        d.escalatedAt = nowTs;

        emit DisputeEscalated(escrowId, milestoneIndex, msg.sender, nowTs);
    }

    function resolveDispute(
        bytes32 escrowId,
        uint8 milestoneIndex,
        uint16 payeeBps,
        bytes32 rulingHash
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.arbiter) revert Unauthorized();
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();
        if (payeeBps > BPS_DENOMINATOR) revert InvalidSplitBps();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (m.status != MilestoneStatus.DISPUTED) revert MilestoneNotDisputed();

        DisputeData storage d = _disputes[escrowId][milestoneIndex];
        bool responseWindowPassed = uint64(block.timestamp) >=
            d.openedAt + escrow.disputeResponseWindowSeconds;
        if (!d.escalated && !responseWindowPassed) {
            revert DisputeNotEscalated();
        }

        uint256 amount = m.amount;
        uint256 arbiterFee = (amount * escrow.arbiterFeeBps) / BPS_DENOMINATOR;
        uint256 distributable = amount - arbiterFee;
        uint256 payeeGross = (distributable * payeeBps) / BPS_DENOMINATOR;
        uint256 platformFee = (payeeGross * escrow.platformFeeBps) / BPS_DENOMINATOR;
        uint256 payeeNet = payeeGross - platformFee;
        uint256 payerRefund = distributable - payeeGross;

        m.status = MilestoneStatus.SPLIT_SETTLED;
        d.finalPayeeBps = payeeBps;
        d.rulingHash = rulingHash;

        totalLocked[escrow.token] -= amount;
        accruedFees[escrow.token] += platformFee;
        escrow.releasedAmount += payeeGross;
        escrow.refundedAmount += payerRefund;
        escrow.settledMilestoneCount += 1;

        IERC20 token = IERC20(escrow.token);
        _payoutOrCredit(token, escrow.arbiter, arbiterFee);
        _payoutOrCredit(token, escrow.payee, payeeNet);
        _payoutOrCredit(token, escrow.payer, payerRefund);

        emit DisputeResolved(
            escrowId,
            milestoneIndex,
            msg.sender,
            payeeBps,
            payeeNet,
            payerRefund,
            platformFee,
            arbiterFee,
            RESOLUTION_ARBITER,
            rulingHash
        );
        _checkAndCompleteEscrow(escrowId, escrow);
    }

    /**
     * @notice Liveness failsafe: if an escalated dispute remains unresolved for ARBITER_TIMEOUT
     *         (60 days), either party can trigger a fee-free 50/50 split so funds are never locked forever.
     */
    function claimArbiterTimeoutSplit(
        bytes32 escrowId,
        uint8 milestoneIndex
    ) external nonReentrant {
        EscrowData storage escrow = _requireActiveEscrow(escrowId);
        if (msg.sender != escrow.payer && msg.sender != escrow.payee) {
            revert Unauthorized();
        }
        if (milestoneIndex >= escrow.milestoneCount) revert MilestoneOutOfBounds();

        MilestoneData storage m = _milestones[escrowId][milestoneIndex];
        if (m.status != MilestoneStatus.DISPUTED) revert MilestoneNotDisputed();

        DisputeData storage d = _disputes[escrowId][milestoneIndex];
        if (!d.escalated) revert DisputeNotEscalated();
        if (uint64(block.timestamp) < d.escalatedAt + ARBITER_TIMEOUT) {
            revert ArbiterTimeoutNotElapsed();
        }

        uint256 amount = m.amount;
        uint256 payeeNet = amount / 2;
        uint256 payerRefund = amount - payeeNet;

        m.status = MilestoneStatus.SPLIT_SETTLED;
        d.finalPayeeBps = 5_000;

        totalLocked[escrow.token] -= amount;
        escrow.releasedAmount += payeeNet;
        escrow.refundedAmount += payerRefund;
        escrow.settledMilestoneCount += 1;

        IERC20 token = IERC20(escrow.token);
        _payoutOrCredit(token, escrow.payee, payeeNet);
        _payoutOrCredit(token, escrow.payer, payerRefund);

        emit DisputeResolved(
            escrowId,
            milestoneIndex,
            msg.sender,
            5_000,
            payeeNet,
            payerRefund,
            0,
            0,
            RESOLUTION_TIMEOUT,
            bytes32(0)
        );
        _checkAndCompleteEscrow(escrowId, escrow);
    }

    // -------------------------------------------------------------------------
    // Pull Withdrawal & Protocol Fee Treasury
    // -------------------------------------------------------------------------

    function claimBalance(address token) external nonReentrant {
        uint256 amount = claimableBalances[msg.sender][token];
        if (amount == 0) revert NothingToClaim();

        claimableBalances[msg.sender][token] = 0;
        totalClaimable[token] -= amount;

        IERC20(token).safeTransfer(msg.sender, amount);
        emit WithdrawalClaimed(msg.sender, token, amount);
    }

    function withdrawProtocolFees(
        address token,
        address recipient
    ) external onlyOwner nonReentrant {
        if (recipient == address(0)) revert InvalidAddress();
        uint256 amount = accruedFees[token];
        if (amount == 0) revert NothingToClaim();

        accruedFees[token] = 0;
        IERC20(token).safeTransfer(recipient, amount);
        emit ProtocolFeesWithdrawn(token, recipient, amount);
    }

    // -------------------------------------------------------------------------
    // Scoped Governance (NEVER touches existing escrow funds or parameters)
    // -------------------------------------------------------------------------

    function setCreationsPaused(bool paused) external onlyGuardianOrOwner {
        creationsPaused = paused;
        emit CreationsPauseUpdated(paused, msg.sender);
    }

    function setDefaultConfig(
        address newTreasury,
        address newDefaultArbiter,
        uint16 newPlatformFeeBps,
        uint16 newArbiterFeeBps
    ) external onlyOwner {
        if (newTreasury == address(0) || newDefaultArbiter == address(0)) {
            revert InvalidAddress();
        }
        if (
            newPlatformFeeBps > MAX_PLATFORM_FEE_BPS ||
            newArbiterFeeBps > MAX_ARBITER_FEE_BPS
        ) {
            revert InvalidFeeBps();
        }
        treasury = newTreasury;
        defaultArbiter = newDefaultArbiter;
        defaultPlatformFeeBps = newPlatformFeeBps;
        defaultArbiterFeeBps = newArbiterFeeBps;
        emit DefaultConfigUpdated(
            newTreasury,
            newDefaultArbiter,
            newPlatformFeeBps,
            newArbiterFeeBps
        );
    }

    function setGuardian(address newGuardian) external onlyOwner {
        if (newGuardian == address(0)) revert InvalidAddress();
        address prev = guardian;
        guardian = newGuardian;
        emit GuardianUpdated(prev, newGuardian);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert InvalidAddress();
        pendingOwner = newOwner;
        emit OwnershipTransferStarted(owner, newOwner);
    }

    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert Unauthorized();
        address prev = owner;
        owner = msg.sender;
        pendingOwner = address(0);
        emit OwnershipTransferred(prev, msg.sender);
    }

    // -------------------------------------------------------------------------
    // Views
    // -------------------------------------------------------------------------

    function getEscrow(
        bytes32 escrowId
    ) external view returns (EscrowData memory) {
        return _escrows[escrowId];
    }

    function getMilestone(
        bytes32 escrowId,
        uint8 milestoneIndex
    ) external view returns (MilestoneData memory) {
        return _milestones[escrowId][milestoneIndex];
    }

    function getDispute(
        bytes32 escrowId,
        uint8 milestoneIndex
    ) external view returns (DisputeData memory) {
        return _disputes[escrowId][milestoneIndex];
    }

    function computeEscrowId(
        address payer,
        address payee,
        bytes32 salt
    ) external view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, payer, payee, salt));
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _requireActiveEscrow(
        bytes32 escrowId
    ) private view returns (EscrowData storage escrow) {
        escrow = _escrows[escrowId];
        if (escrow.status == EscrowStatus.NONE) revert EscrowNotFound();
        if (escrow.status != EscrowStatus.ACTIVE) revert EscrowNotActive();
    }

    function _releaseMilestone(
        bytes32 escrowId,
        EscrowData storage escrow,
        uint8 milestoneIndex,
        MilestoneData storage m,
        bool isAutoRelease
    ) private {
        uint256 amount = m.amount;
        uint256 platformFee = (amount * escrow.platformFeeBps) / BPS_DENOMINATOR;
        uint256 payeeNet = amount - platformFee;

        m.status = MilestoneStatus.RELEASED;
        m.reviewDeadline = 0;

        totalLocked[escrow.token] -= amount;
        accruedFees[escrow.token] += platformFee;
        escrow.releasedAmount += amount;
        escrow.settledMilestoneCount += 1;

        _payoutOrCredit(IERC20(escrow.token), escrow.payee, payeeNet);

        emit MilestoneReleased(
            escrowId,
            milestoneIndex,
            msg.sender,
            payeeNet,
            platformFee,
            isAutoRelease
        );
        _checkAndCompleteEscrow(escrowId, escrow);
    }

    function _checkAndCompleteEscrow(
        bytes32 escrowId,
        EscrowData storage escrow
    ) private {
        if (escrow.settledMilestoneCount == escrow.milestoneCount) {
            escrow.status = EscrowStatus.COMPLETED;
            emit EscrowCompleted(escrowId);
        }
    }

    /**
     * @dev Self-call helper for safe try/catch around SafeERC20.safeTransfer.
     *      Callable ONLY by this contract itself.
     */
    function executeSafeTransfer(
        IERC20 token,
        address to,
        uint256 amount
    ) external {
        if (msg.sender != address(this)) revert Unauthorized();
        token.safeTransfer(to, amount);
    }

    function _payoutOrCredit(
        IERC20 token,
        address to,
        uint256 amount
    ) private {
        if (amount == 0) return;
        try this.executeSafeTransfer(token, to, amount) {
            // Direct push succeeded.
        } catch {
            // Fallback to pull balance so a blacklisted or reverting address
            // can never DoS the counterparty's settlement.
            claimableBalances[to][address(token)] += amount;
            totalClaimable[address(token)] += amount;
            emit WithdrawalCredited(to, address(token), amount);
        }
    }
}
