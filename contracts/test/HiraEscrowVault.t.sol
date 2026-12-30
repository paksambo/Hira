// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Test } from "forge-std/Test.sol";
import { HiraEscrowVault } from "../src/HiraEscrowVault.sol";
import { IHiraEscrowVault } from "../src/interfaces/IHiraEscrowVault.sol";
import {
    MockFeeOnTransferToken,
    MockNonStandardUSDT,
    MockStablecoin
} from "./mocks/MockTokens.sol";

contract HiraEscrowVaultTest is Test {
    HiraEscrowVault internal vault;
    MockStablecoin internal usdc;
    MockStablecoin internal idrx0; // 0-decimal IDRX (Polygon/BSC)
    MockStablecoin internal idrx2; // 2-decimal IDRX (Base)
    MockNonStandardUSDT internal usdt;
    MockFeeOnTransferToken internal feeToken;

    address internal owner = makeAddr("owner");
    address internal guardian = makeAddr("guardian");
    address internal treasury = makeAddr("treasury");
    address internal arbiter = makeAddr("arbiter");
    address internal payer = makeAddr("payer");
    address internal payee = makeAddr("payee");
    address internal stranger = makeAddr("stranger");

    uint16 internal constant PLATFORM_FEE_BPS = 50; // 0.5%
    uint16 internal constant ARBITER_FEE_BPS = 200; // 2.0%
    uint32 internal constant REVIEW_WINDOW = 7 days;
    uint32 internal constant DISPUTE_WINDOW = 5 days;

    function setUp() public {
        vault = new HiraEscrowVault(
            owner,
            guardian,
            treasury,
            arbiter,
            PLATFORM_FEE_BPS,
            ARBITER_FEE_BPS
        );

        usdc = new MockStablecoin("USD Coin", "USDC", 6);
        idrx0 = new MockStablecoin("IDRX", "IDRX", 0);
        idrx2 = new MockStablecoin("IDRX", "IDRX", 2);
        usdt = new MockNonStandardUSDT();
        feeToken = new MockFeeOnTransferToken();

        usdc.mint(payer, 100_000e6);
        idrx0.mint(payer, 100_000_000);
        idrx2.mint(payer, 100_000_000e2);
        usdt.mint(payer, 100_000e6);
        feeToken.mint(payer, 100_000e18);
    }

    function _defaultCreateParams(
        address tokenAddr,
        IHiraEscrowVault.FundingMode mode,
        uint256 m0,
        uint256 m1
    ) internal pure returns (IHiraEscrowVault.CreateEscrowParams memory) {
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = m0;
        amounts[1] = m1;
        uint64[] memory dueDates = new uint64[](2);
        dueDates[0] = 0;
        dueDates[1] = 0;

        return IHiraEscrowVault.CreateEscrowParams({
            salt: keccak256("contract-1"),
            payee: address(0),
            token: tokenAddr,
            fundingMode: mode,
            reviewWindowSeconds: REVIEW_WINDOW,
            disputeResponseWindowSeconds: DISPUTE_WINDOW,
            maxRevisions: 2,
            contractSpecHash: keccak256("spec-v1"),
            milestoneAmounts: amounts,
            milestoneDueDates: dueDates
        });
    }

    function _createAndFundUpfront(
        address tokenAddr,
        uint256 m0,
        uint256 m1
    ) internal returns (bytes32 escrowId) {
        IHiraEscrowVault.CreateEscrowParams memory params = _defaultCreateParams(
            tokenAddr,
            IHiraEscrowVault.FundingMode.UPFRONT_FULL,
            m0,
            m1
        );
        params.payee = payee;

        vm.startPrank(payer);
        escrowId = vault.createEscrow(params);
        MockStablecoin(tokenAddr).approve(address(vault), m0 + m1);
        uint8[] memory indexes = new uint8[](2);
        indexes[0] = 0;
        indexes[1] = 1;
        vault.fundMilestones(escrowId, indexes);
        vm.stopPrank();
    }

    function test_HappyPath_UpfrontFull_RevisionAndApprove() public {
        bytes32 escrowId = _createAndFundUpfront(address(usdc), 1_000e6, 2_000e6);

        // Milestone 0: deliver -> revision 1 -> deliver -> revision 2 -> deliver -> approve
        vm.prank(payee);
        vault.submitDeliverable(escrowId, 0, keccak256("deliverable-v1"));

        vm.prank(payer);
        vault.requestRevision(escrowId, 0, keccak256("fix-header"));

        vm.prank(payee);
        vault.submitDeliverable(escrowId, 0, keccak256("deliverable-v2"));

        vm.prank(payer);
        vault.requestRevision(escrowId, 0, keccak256("fix-footer"));

        vm.prank(payee);
        vault.submitDeliverable(escrowId, 0, keccak256("deliverable-v3"));

        // 3rd revision exceeds maxRevisions (2)
        vm.prank(payer);
        vm.expectRevert(IHiraEscrowVault.MaxRevisionsExceeded.selector);
        vault.requestRevision(escrowId, 0, keccak256("too-many"));

        vm.prank(payer);
        vault.approveMilestone(escrowId, 0);

        uint256 fee0 = (1_000e6 * uint256(PLATFORM_FEE_BPS)) / 10_000;
        assertEq(usdc.balanceOf(payee), 1_000e6 - fee0);
        assertEq(vault.accruedFees(address(usdc)), fee0);
        assertEq(vault.totalLocked(address(usdc)), 2_000e6);

        // Milestone 1: deliver -> auto-release after 7 days by stranger
        vm.prank(payee);
        vault.submitDeliverable(escrowId, 1, keccak256("m1-final"));

        // Too early
        vm.warp(block.timestamp + REVIEW_WINDOW - 1);
        vm.prank(stranger);
        vm.expectRevert(IHiraEscrowVault.ReviewWindowNotElapsed.selector);
        vault.claimAutoRelease(escrowId, 1);

        // Exact deadline
        vm.warp(block.timestamp + 1);
        vm.prank(stranger);
        vault.claimAutoRelease(escrowId, 1);

        uint256 fee1 = (2_000e6 * uint256(PLATFORM_FEE_BPS)) / 10_000;
        assertEq(usdc.balanceOf(payee), 3_000e6 - fee0 - fee1);
        assertEq(vault.totalLocked(address(usdc)), 0);
        assertEq(vault.accruedFees(address(usdc)), fee0 + fee1);
        assertEq(
            uint8(vault.getEscrow(escrowId).status),
            uint8(IHiraEscrowVault.EscrowStatus.COMPLETED)
        );

        // Withdraw protocol fees
        vm.prank(owner);
        vault.withdrawProtocolFees(address(usdc), treasury);
        assertEq(usdc.balanceOf(treasury), fee0 + fee1);
        assertEq(usdc.balanceOf(address(vault)), 0);
    }

    function test_SequentialFunding_And_CancelUnfundedMilestone() public {
        IHiraEscrowVault.CreateEscrowParams memory params = _defaultCreateParams(
            address(usdc),
            IHiraEscrowVault.FundingMode.SEQUENTIAL_PER_MILESTONE,
            500e6,
            750e6
        );
        params.payee = payee;

        vm.startPrank(payer);
        bytes32 escrowId = vault.createEscrow(params);
        usdc.approve(address(vault), 500e6);
        uint8[] memory idx = new uint8[](1);
        idx[0] = 0;
        vault.fundMilestones(escrowId, idx);
        vm.stopPrank();

        vm.prank(payee);
        vault.submitDeliverable(escrowId, 0, keccak256("m0"));
        vm.prank(payer);
        vault.approveMilestone(escrowId, 0);

        // Parties stop early and cancel unfunded milestone 1
        vm.prank(payer);
        vault.cancelUnfundedMilestone(escrowId, 1);

        assertEq(
            uint8(vault.getEscrow(escrowId).status),
            uint8(IHiraEscrowVault.EscrowStatus.COMPLETED)
        );
    }

    function test_Tier1_MutualSplit_ZeroArbiterFee_And_AntiFrontrun() public {
        bytes32 escrowId = _createAndFundUpfront(address(usdc), 1_000e6, 1_000e6);
        uint256 payerBefore = usdc.balanceOf(payer);

        vm.prank(payee);
        vault.submitDeliverable(escrowId, 0, keccak256("m0"));

        vm.prank(payer);
        vault.openDispute(escrowId, 0, keccak256("incomplete-scope"));

        // Payee proposes 70% payee / 30% payer
        vm.prank(payee);
        vault.proposeMutualSplit(escrowId, 0, 7_000);

        // Payee cannot accept own proposal
        vm.prank(payee);
        vm.expectRevert(IHiraEscrowVault.CannotAcceptOwnProposal.selector);
        vault.acceptMutualSplit(escrowId, 0, 7_000, 1);

        // Payee front-runs with 90% (nonce becomes 2); payer's tx expecting (7000, 1) must revert
        vm.prank(payee);
        vault.proposeMutualSplit(escrowId, 0, 9_000);

        vm.prank(payer);
        vm.expectRevert(IHiraEscrowVault.SplitProposalMismatch.selector);
        vault.acceptMutualSplit(escrowId, 0, 7_000, 1);

        // Payer counter-proposes 60% (nonce 3) and payee accepts
        vm.prank(payer);
        vault.proposeMutualSplit(escrowId, 0, 6_000);

        vm.prank(payee);
        vault.acceptMutualSplit(escrowId, 0, 6_000, 3);

        uint256 payeeGross = 600e6;
        uint256 platformFee = (payeeGross * uint256(PLATFORM_FEE_BPS)) / 10_000;
        assertEq(usdc.balanceOf(payee), payeeGross - platformFee);
        assertEq(usdc.balanceOf(payer), payerBefore + 400e6);
        assertEq(usdc.balanceOf(arbiter), 0); // 0% arbiter fee on mutual split!
    }

    function test_Tier2_ArbiterEscalation_And_Ruling() public {
        bytes32 escrowId = _createAndFundUpfront(address(usdc), 1_000e6, 500e6);
        uint256 payerBefore = usdc.balanceOf(payer);

        vm.prank(payer);
        vault.openDispute(escrowId, 0, keccak256("dispute-reason"));

        // Arbiter cannot rule before escalation or response window
        vm.prank(arbiter);
        vm.expectRevert(IHiraEscrowVault.DisputeNotEscalated.selector);
        vault.resolveDispute(escrowId, 0, 5_000, keccak256("ruling"));

        // Escalate
        vm.prank(payee);
        vault.escalateToArbiter(escrowId, 0);

        // Arbiter rules 65% to payee
        vm.prank(arbiter);
        vault.resolveDispute(escrowId, 0, 6_500, keccak256("ruling-65-35"));

        uint256 arbiterFee = (1_000e6 * uint256(ARBITER_FEE_BPS)) / 10_000; // 20 USDC
        uint256 distributable = 1_000e6 - arbiterFee; // 980 USDC
        uint256 payeeGross = (distributable * 6_500) / 10_000; // 637 USDC
        uint256 platformFee = (payeeGross * uint256(PLATFORM_FEE_BPS)) / 10_000;
        uint256 payeeNet = payeeGross - platformFee;
        uint256 payerRefund = distributable - payeeGross;

        assertEq(usdc.balanceOf(arbiter), arbiterFee);
        assertEq(usdc.balanceOf(payee), payeeNet);
        assertEq(usdc.balanceOf(payer), payerBefore + payerRefund);
        assertEq(arbiterFee + platformFee + payeeNet + payerRefund, 1_000e6);
    }

    function test_ArbiterTimeoutFailsafe_60Days() public {
        bytes32 escrowId = _createAndFundUpfront(address(usdc), 1_001e6, 500e6);
        uint256 payerBefore = usdc.balanceOf(payer);

        vm.prank(payee);
        vault.openDispute(escrowId, 0, keccak256("reason"));
        vm.prank(payee);
        vault.escalateToArbiter(escrowId, 0);

        vm.warp(block.timestamp + vault.ARBITER_TIMEOUT() - 1);
        vm.prank(payee);
        vm.expectRevert(IHiraEscrowVault.ArbiterTimeoutNotElapsed.selector);
        vault.claimArbiterTimeoutSplit(escrowId, 0);

        vm.warp(block.timestamp + 1);
        vm.prank(payee);
        vault.claimArbiterTimeoutSplit(escrowId, 0);

        assertEq(usdc.balanceOf(payee), 500_500_000);
        assertEq(usdc.balanceOf(payer), payerBefore + 500_500_000);
        assertEq(usdc.balanceOf(arbiter), 0);
        assertEq(vault.accruedFees(address(usdc)), 0);
    }

    function test_AbandonedRefund_ZeroFee() public {
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 800e6;
        uint64[] memory dueDates = new uint64[](1);
        dueDates[0] = uint64(block.timestamp + 3 days);

        IHiraEscrowVault.CreateEscrowParams memory params = IHiraEscrowVault.CreateEscrowParams({
            salt: keccak256("abandoned-1"),
            payee: payee,
            token: address(usdc),
            fundingMode: IHiraEscrowVault.FundingMode.UPFRONT_FULL,
            reviewWindowSeconds: REVIEW_WINDOW,
            disputeResponseWindowSeconds: DISPUTE_WINDOW,
            maxRevisions: 1,
            contractSpecHash: keccak256("spec"),
            milestoneAmounts: amounts,
            milestoneDueDates: dueDates
        });

        vm.startPrank(payer);
        bytes32 escrowId = vault.createEscrow(params);
        usdc.approve(address(vault), 800e6);
        uint8[] memory idx = new uint8[](1);
        idx[0] = 0;
        vault.fundMilestones(escrowId, idx);
        uint256 payerAfterFund = usdc.balanceOf(payer);

        vm.warp(dueDates[0] + vault.ABANDONED_GRACE_PERIOD());
        vault.claimAbandonedRefund(escrowId, 0);
        vm.stopPrank();

        assertEq(usdc.balanceOf(payer), payerAfterFund + 800e6);
        assertEq(vault.accruedFees(address(usdc)), 0);
    }

    function test_BlacklistedRecipient_DoesNotBlockCounterpartyInSplit() public {
        bytes32 escrowId = _createAndFundUpfront(address(usdc), 1_000e6, 500e6);
        uint256 payerBefore = usdc.balanceOf(payer);

        vm.prank(payer);
        vault.openDispute(escrowId, 0, keccak256("dispute"));
        vm.prank(payer);
        vault.proposeMutualSplit(escrowId, 0, 5_000);

        // Payee gets blacklisted on USDC before settlement
        usdc.setBlacklisted(payee, true);

        // Settlement STILL succeeds: payer gets direct refund, payee's share moves to claimableBalances
        vm.prank(payee);
        vault.acceptMutualSplit(escrowId, 0, 5_000, 1);

        uint256 payeeGross = 500e6;
        uint256 fee = (payeeGross * uint256(PLATFORM_FEE_BPS)) / 10_000;
        assertEq(usdc.balanceOf(payer), payerBefore + 500e6);
        assertEq(vault.claimableBalances(payee, address(usdc)), payeeGross - fee);
        assertEq(vault.totalClaimable(address(usdc)), payeeGross - fee);

        // Once unblacklisted, payee claims pull balance
        usdc.setBlacklisted(payee, false);
        vm.prank(payee);
        vault.claimBalance(address(usdc));
        assertEq(usdc.balanceOf(payee), payeeGross - fee);
        assertEq(vault.totalClaimable(address(usdc)), 0);
    }

    function test_NonStandardUSDT_And_ZeroDecimalIDRX() public {
        // Non-standard void-return USDT
        IHiraEscrowVault.CreateEscrowParams memory usdtParams = _defaultCreateParams(
            address(usdt),
            IHiraEscrowVault.FundingMode.UPFRONT_FULL,
            400e6,
            600e6
        );
        usdtParams.payee = payee;

        vm.startPrank(payer);
        bytes32 usdtEscrow = vault.createEscrow(usdtParams);
        usdt.approve(address(vault), 1_000e6);
        uint8[] memory idx = new uint8[](2);
        idx[0] = 0;
        idx[1] = 1;
        vault.fundMilestones(usdtEscrow, idx);
        vault.approveMilestone(usdtEscrow, 0);
        vm.stopPrank();
        assertEq(usdt.balanceOf(payee), 398e6);

        // 0-decimal IDRX (e.g. 10,000,000 IDRX)
        IHiraEscrowVault.CreateEscrowParams memory idrxParams = _defaultCreateParams(
            address(idrx0),
            IHiraEscrowVault.FundingMode.UPFRONT_FULL,
            5_000_000,
            5_000_000
        );
        idrxParams.salt = keccak256("idrx-contract");
        idrxParams.payee = payee;

        vm.startPrank(payer);
        bytes32 idrxEscrow = vault.createEscrow(idrxParams);
        idrx0.approve(address(vault), 10_000_000);
        vault.fundMilestones(idrxEscrow, idx);
        vault.approveMilestone(idrxEscrow, 0);
        vm.stopPrank();
        assertEq(idrx0.balanceOf(payee), 4_975_000);
    }

    function test_RejectsFeeOnTransferToken() public {
        IHiraEscrowVault.CreateEscrowParams memory params = _defaultCreateParams(
            address(feeToken),
            IHiraEscrowVault.FundingMode.UPFRONT_FULL,
            100e18,
            100e18
        );
        params.payee = payee;

        vm.startPrank(payer);
        bytes32 escrowId = vault.createEscrow(params);
        feeToken.approve(address(vault), 200e18);
        uint8[] memory idx = new uint8[](2);
        idx[0] = 0;
        idx[1] = 1;
        vm.expectRevert(IHiraEscrowVault.FeeOnTransferNotSupported.selector);
        vault.fundMilestones(escrowId, idx);
        vm.stopPrank();
    }

    function test_GuardianPause_NeverBlocksActiveEscrows() public {
        bytes32 escrowId = _createAndFundUpfront(address(usdc), 1_000e6, 1_000e6);

        vm.prank(guardian);
        vault.setCreationsPaused(true);

        // New creations are blocked
        IHiraEscrowVault.CreateEscrowParams memory params = _defaultCreateParams(
            address(usdc),
            IHiraEscrowVault.FundingMode.UPFRONT_FULL,
            100e6,
            100e6
        );
        params.salt = keccak256("new-blocked");
        params.payee = payee;

        vm.prank(payer);
        vm.expectRevert(IHiraEscrowVault.CreationsPaused.selector);
        vault.createEscrow(params);

        // Existing escrows still deliver & release normally!
        vm.prank(payee);
        vault.submitDeliverable(escrowId, 0, keccak256("deliver-during-pause"));
        vm.prank(payer);
        vault.approveMilestone(escrowId, 0);
        assertGt(usdc.balanceOf(payee), 0);
    }

    function testFuzz_ArbiterRuling_ExactConservation(
        uint96 rawAmount,
        uint16 payeeBps
    ) public {
        uint256 amount = bound(uint256(rawAmount), 1, 50_000e6);
        uint16 bps = uint16(bound(uint256(payeeBps), 0, 10_000));

        uint256[] memory amounts = new uint256[](1);
        amounts[0] = amount;
        uint64[] memory dueDates = new uint64[](1);
        dueDates[0] = 0;

        IHiraEscrowVault.CreateEscrowParams memory params = IHiraEscrowVault.CreateEscrowParams({
            salt: keccak256(abi.encode("fuzz", amount, bps)),
            payee: payee,
            token: address(usdc),
            fundingMode: IHiraEscrowVault.FundingMode.UPFRONT_FULL,
            reviewWindowSeconds: REVIEW_WINDOW,
            disputeResponseWindowSeconds: DISPUTE_WINDOW,
            maxRevisions: 1,
            contractSpecHash: keccak256("fuzz-spec"),
            milestoneAmounts: amounts,
            milestoneDueDates: dueDates
        });

        vm.startPrank(payer);
        bytes32 escrowId = vault.createEscrow(params);
        usdc.approve(address(vault), amount);
        uint8[] memory idx = new uint8[](1);
        idx[0] = 0;
        vault.fundMilestones(escrowId, idx);
        vault.openDispute(escrowId, 0, keccak256("fuzz-dispute"));
        vault.escalateToArbiter(escrowId, 0);
        vm.stopPrank();

        uint256 payerBefore = usdc.balanceOf(payer);
        uint256 payeeBefore = usdc.balanceOf(payee);
        uint256 arbiterBefore = usdc.balanceOf(arbiter);
        uint256 feesBefore = vault.accruedFees(address(usdc));

        vm.prank(arbiter);
        vault.resolveDispute(escrowId, 0, bps, keccak256("fuzz-ruling"));

        uint256 totalDistributed = (usdc.balanceOf(payer) - payerBefore) +
            (usdc.balanceOf(payee) - payeeBefore) +
            (usdc.balanceOf(arbiter) - arbiterBefore) +
            (vault.accruedFees(address(usdc)) - feesBefore);

        assertEq(totalDistributed, amount);
        assertEq(vault.totalLocked(address(usdc)), 0);
        assertEq(
            usdc.balanceOf(address(vault)),
            vault.totalLocked(address(usdc)) +
                vault.totalClaimable(address(usdc)) +
                vault.accruedFees(address(usdc))
        );
    }
}
