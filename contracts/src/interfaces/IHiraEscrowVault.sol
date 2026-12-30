// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IHiraEscrowVault {
    enum FundingMode {
        UPFRONT_FULL,
        SEQUENTIAL_PER_MILESTONE
    }

    enum EscrowStatus {
        NONE,
        CREATED,
        ACTIVE,
        COMPLETED,
        CANCELLED
    }

    enum MilestoneStatus {
        UNFUNDED,
        FUNDED,
        DELIVERED,
        REVISION_REQUESTED,
        DISPUTED,
        RELEASED,
        REFUNDED,
        SPLIT_SETTLED
    }

    struct CreateEscrowParams {
        bytes32 salt;
        address payee;
        address token;
        FundingMode fundingMode;
        uint32 reviewWindowSeconds;
        uint32 disputeResponseWindowSeconds;
        uint8 maxRevisions;
        bytes32 contractSpecHash;
        uint256[] milestoneAmounts;
        uint64[] milestoneDueDates;
    }

    struct EscrowData {
        address payer;
        address payee;
        address arbiter;
        address token;
        FundingMode fundingMode;
        EscrowStatus status;
        uint16 platformFeeBps;
        uint16 arbiterFeeBps;
        uint32 reviewWindowSeconds;
        uint32 disputeResponseWindowSeconds;
        uint8 maxRevisions;
        uint8 milestoneCount;
        uint8 settledMilestoneCount;
        uint64 createdAt;
        bytes32 contractSpecHash;
        uint256 totalAmount;
        uint256 fundedAmount;
        uint256 releasedAmount;
        uint256 refundedAmount;
    }

    struct MilestoneData {
        uint256 amount;
        uint64 dueAt;
        uint64 submittedAt;
        uint64 reviewDeadline;
        uint8 revisionCount;
        MilestoneStatus status;
        bytes32 deliverableHash;
    }

    struct DisputeData {
        address openedBy;
        uint64 openedAt;
        uint64 escalatedAt;
        bool escalated;
        bytes32 reasonHash;
        address splitProposer;
        uint16 proposedPayeeBps;
        uint32 splitProposalNonce;
        bytes32 rulingHash;
        uint16 finalPayeeBps;
    }

    // Custom errors
    error Unauthorized();
    error CreationsPaused();
    error InvalidAddress();
    error SamePayerAndPayee();
    error InvalidFeeBps();
    error InvalidWindow();
    error InvalidMaxRevisions();
    error InvalidMilestones();
    error EscrowAlreadyExists();
    error EscrowNotFound();
    error EscrowNotActive();
    error EscrowNotCancellable();
    error MilestoneOutOfBounds();
    error MilestoneNotUnfunded();
    error MilestoneNotFunded();
    error MilestoneNotDelivered();
    error MilestoneNotDisputable();
    error MilestoneNotDisputed();
    error UpfrontMustFundAllMilestones();
    error FeeOnTransferNotSupported();
    error MaxRevisionsExceeded();
    error ReviewWindowNotElapsed();
    error ReviewWindowElapsed();
    error DueDateNotConfigured();
    error AbandonmentGraceNotElapsed();
    error InvalidSplitBps();
    error SplitProposalMismatch();
    error CannotAcceptOwnProposal();
    error AlreadyEscalated();
    error DisputeNotEscalated();
    error ArbiterTimeoutNotElapsed();
    error NothingToClaim();

    // Events
    event EscrowCreated(
        bytes32 indexed escrowId,
        address indexed payer,
        address indexed payee,
        address arbiter,
        address token,
        FundingMode fundingMode,
        uint256 totalAmount,
        uint8 milestoneCount,
        uint16 platformFeeBps,
        uint16 arbiterFeeBps,
        uint32 reviewWindowSeconds,
        uint32 disputeResponseWindowSeconds,
        uint8 maxRevisions,
        bytes32 contractSpecHash
    );

    event MilestoneFunded(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed funder,
        uint256 amount
    );

    event EscrowCancelled(bytes32 indexed escrowId, address indexed cancelledBy);
    event MilestoneCancelled(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed cancelledBy
    );

    event DeliverableSubmitted(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed payee,
        bytes32 deliverableHash,
        uint64 reviewDeadline
    );

    event RevisionRequested(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed payer,
        uint8 revisionCount,
        bytes32 reasonHash
    );

    event MilestoneReleased(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed triggeredBy,
        uint256 payeeNetAmount,
        uint256 platformFee,
        bool isAutoRelease
    );

    event MilestoneRefunded(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed triggeredBy,
        uint256 refundAmount,
        bool isAbandonedClaim
    );

    event DisputeOpened(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed openedBy,
        bytes32 reasonHash
    );

    event MutualSplitProposed(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed proposer,
        uint16 payeeBps,
        uint32 nonce
    );

    event DisputeEscalated(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed escalatedBy,
        uint64 escalatedAt
    );

    event DisputeResolved(
        bytes32 indexed escrowId,
        uint8 indexed milestoneIndex,
        address indexed resolvedBy,
        uint16 payeeBps,
        uint256 payeeNetAmount,
        uint256 payerRefundAmount,
        uint256 platformFee,
        uint256 arbiterFee,
        uint8 resolutionType, // 1 = MUTUAL, 2 = ARBITER, 3 = TIMEOUT
        bytes32 rulingHash
    );

    event EscrowCompleted(bytes32 indexed escrowId);

    event WithdrawalCredited(
        address indexed recipient,
        address indexed token,
        uint256 amount
    );

    event WithdrawalClaimed(
        address indexed recipient,
        address indexed token,
        uint256 amount
    );

    event ProtocolFeesWithdrawn(
        address indexed token,
        address indexed recipient,
        uint256 amount
    );

    event CreationsPauseUpdated(bool paused, address indexed guardian);
    event DefaultConfigUpdated(
        address indexed treasury,
        address indexed defaultArbiter,
        uint16 defaultPlatformFeeBps,
        uint16 defaultArbiterFeeBps
    );
    event GuardianUpdated(address indexed previousGuardian, address indexed newGuardian);
    event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    function createEscrow(CreateEscrowParams calldata params) external returns (bytes32 escrowId);
    function fundMilestones(bytes32 escrowId, uint8[] calldata milestoneIndexes) external;
    function cancelUnfundedEscrow(bytes32 escrowId) external;
    function cancelUnfundedMilestone(bytes32 escrowId, uint8 milestoneIndex) external;
    function submitDeliverable(bytes32 escrowId, uint8 milestoneIndex, bytes32 deliverableHash) external;
    function approveMilestone(bytes32 escrowId, uint8 milestoneIndex) external;
    function requestRevision(bytes32 escrowId, uint8 milestoneIndex, bytes32 reasonHash) external;
    function claimAutoRelease(bytes32 escrowId, uint8 milestoneIndex) external;
    function claimAbandonedRefund(bytes32 escrowId, uint8 milestoneIndex) external;
    function openDispute(bytes32 escrowId, uint8 milestoneIndex, bytes32 reasonHash) external;
    function proposeMutualSplit(bytes32 escrowId, uint8 milestoneIndex, uint16 payeeBps) external;
    function acceptMutualSplit(
        bytes32 escrowId,
        uint8 milestoneIndex,
        uint16 expectedPayeeBps,
        uint32 expectedNonce
    ) external;
    function escalateToArbiter(bytes32 escrowId, uint8 milestoneIndex) external;
    function resolveDispute(
        bytes32 escrowId,
        uint8 milestoneIndex,
        uint16 payeeBps,
        bytes32 rulingHash
    ) external;
    function claimArbiterTimeoutSplit(bytes32 escrowId, uint8 milestoneIndex) external;
    function claimBalance(address token) external;

    function getEscrow(bytes32 escrowId) external view returns (EscrowData memory);
    function getMilestone(bytes32 escrowId, uint8 milestoneIndex) external view returns (MilestoneData memory);
    function getDispute(bytes32 escrowId, uint8 milestoneIndex) external view returns (DisputeData memory);
}
