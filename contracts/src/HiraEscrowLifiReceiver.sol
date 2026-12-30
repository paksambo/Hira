// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import { IHiraEscrowVault } from "./interfaces/IHiraEscrowVault.sol";

/**
 * @title HiraEscrowLifiReceiver
 * @notice Stateless destination-chain adapter for LI.FI Composer cross-chain escrow deposits.
 *
 * Guarantees:
 * - Pulls bridged tokens from the LI.FI Executor (or uses already-transferred balance).
 * - Validates escrow status and milestone eligibility BEFORE calling HiraEscrowVault.
 * - Refunds any positive slippage surplus (available - required) directly to refundRecipient.
 * - Gracefully refunds 100% of bridged funds to refundRecipient if a race condition
 *   occurred in transit (e.g., escrow cancelled, already funded, or insufficient bridged amount),
 *   preventing funds from ever being trapped in the adapter or bridge executor.
 */
contract HiraEscrowLifiReceiver is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint8 public constant REASON_ESCROW_NOT_ACTIVE = 1;
    uint8 public constant REASON_TOKEN_MISMATCH = 2;
    uint8 public constant REASON_MILESTONE_NOT_ELIGIBLE = 3;
    uint8 public constant REASON_INSUFFICIENT_AMOUNT = 4;
    uint8 public constant REASON_VAULT_CALL_FAILED = 5;

    IHiraEscrowVault public immutable VAULT;

    error InvalidVault();
    error InvalidRefundRecipient();

    event BridgeDepositForwarded(
        bytes32 indexed escrowId,
        address indexed token,
        uint256 fundedAmount,
        uint256 surplusRefunded,
        address indexed refundRecipient
    );

    event BridgeDepositRefunded(
        bytes32 indexed escrowId,
        address indexed token,
        uint256 refundedAmount,
        address indexed refundRecipient,
        uint8 reasonCode
    );

    constructor(address vaultAddress) {
        if (vaultAddress == address(0)) revert InvalidVault();
        VAULT = IHiraEscrowVault(vaultAddress);
    }

    /**
     * @notice Invoked by LI.FI Executor on the destination chain after bridging/swapping.
     * @param escrowId Target escrow identifier on HiraEscrowVault.
     * @param milestoneIndexes Milestone indexes to fund atomically.
     * @param token ERC-20 token bridged by LI.FI.
     * @param bridgedAmount Amount approved by or transferred from LI.FI Executor.
     * @param refundRecipient Safe fallback address (typically escrow.payer) for surplus/race refunds.
     */
    function depositFromBridge(
        bytes32 escrowId,
        uint8[] calldata milestoneIndexes,
        address token,
        uint256 bridgedAmount,
        address refundRecipient
    ) external nonReentrant {
        if (refundRecipient == address(0)) revert InvalidRefundRecipient();

        IERC20 erc20 = IERC20(token);
        uint256 currentBal = erc20.balanceOf(address(this));

        // Support both push (tokens pre-transferred to receiver) and pull (LI.FI Executor approved receiver).
        if (currentBal < bridgedAmount) {
            uint256 missing = bridgedAmount - currentBal;
            uint256 allowance = erc20.allowance(msg.sender, address(this));
            uint256 pullAmount = allowance < missing ? allowance : missing;
            if (pullAmount > 0) {
                erc20.safeTransferFrom(msg.sender, address(this), pullAmount);
            }
        }

        uint256 available = erc20.balanceOf(address(this));
        if (available == 0) {
            emit BridgeDepositRefunded(
                escrowId,
                token,
                0,
                refundRecipient,
                REASON_INSUFFICIENT_AMOUNT
            );
            return;
        }

        IHiraEscrowVault.EscrowData memory escrow = VAULT.getEscrow(escrowId);
        // Prefer escrow.payer as refund recipient whenever escrow exists so funds return to payer.
        address safeRefundTo = escrow.payer != address(0)
            ? escrow.payer
            : refundRecipient;

        if (
            escrow.status != IHiraEscrowVault.EscrowStatus.CREATED &&
            escrow.status != IHiraEscrowVault.EscrowStatus.ACTIVE
        ) {
            erc20.safeTransfer(safeRefundTo, available);
            emit BridgeDepositRefunded(
                escrowId,
                token,
                available,
                safeRefundTo,
                REASON_ESCROW_NOT_ACTIVE
            );
            return;
        }

        if (escrow.token != token) {
            erc20.safeTransfer(safeRefundTo, available);
            emit BridgeDepositRefunded(
                escrowId,
                token,
                available,
                safeRefundTo,
                REASON_TOKEN_MISMATCH
            );
            return;
        }

        uint256 len = milestoneIndexes.length;
        if (
            len == 0 ||
            (escrow.fundingMode == IHiraEscrowVault.FundingMode.UPFRONT_FULL &&
                len != escrow.milestoneCount)
        ) {
            erc20.safeTransfer(safeRefundTo, available);
            emit BridgeDepositRefunded(
                escrowId,
                token,
                available,
                safeRefundTo,
                REASON_MILESTONE_NOT_ELIGIBLE
            );
            return;
        }

        uint256 requiredAmount = 0;
        for (uint256 i = 0; i < len; i++) {
            uint8 idx = milestoneIndexes[i];
            if (idx >= escrow.milestoneCount) {
                erc20.safeTransfer(safeRefundTo, available);
                emit BridgeDepositRefunded(
                    escrowId,
                    token,
                    available,
                    safeRefundTo,
                    REASON_MILESTONE_NOT_ELIGIBLE
                );
                return;
            }
            IHiraEscrowVault.MilestoneData memory m = VAULT.getMilestone(
                escrowId,
                idx
            );
            if (m.status != IHiraEscrowVault.MilestoneStatus.UNFUNDED) {
                erc20.safeTransfer(safeRefundTo, available);
                emit BridgeDepositRefunded(
                    escrowId,
                    token,
                    available,
                    safeRefundTo,
                    REASON_MILESTONE_NOT_ELIGIBLE
                );
                return;
            }
            requiredAmount += m.amount;
        }

        if (available < requiredAmount) {
            erc20.safeTransfer(safeRefundTo, available);
            emit BridgeDepositRefunded(
                escrowId,
                token,
                available,
                safeRefundTo,
                REASON_INSUFFICIENT_AMOUNT
            );
            return;
        }

        erc20.forceApprove(address(VAULT), requiredAmount);

        try VAULT.fundMilestones(escrowId, milestoneIndexes) {
            erc20.forceApprove(address(VAULT), 0);
            uint256 surplus = erc20.balanceOf(address(this));
            if (surplus > 0) {
                erc20.safeTransfer(safeRefundTo, surplus);
            }
            emit BridgeDepositForwarded(
                escrowId,
                token,
                requiredAmount,
                surplus,
                safeRefundTo
            );
        } catch {
            erc20.forceApprove(address(VAULT), 0);
            uint256 remaining = erc20.balanceOf(address(this));
            if (remaining > 0) {
                erc20.safeTransfer(safeRefundTo, remaining);
            }
            emit BridgeDepositRefunded(
                escrowId,
                token,
                remaining,
                safeRefundTo,
                REASON_VAULT_CALL_FAILED
            );
        }
    }
}
