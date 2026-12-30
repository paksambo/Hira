// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Test } from "forge-std/Test.sol";
import { StdInvariant } from "forge-std/StdInvariant.sol";
import { HiraEscrowVault } from "../src/HiraEscrowVault.sol";
import { IHiraEscrowVault } from "../src/interfaces/IHiraEscrowVault.sol";
import { MockStablecoin } from "./mocks/MockTokens.sol";

contract EscrowHandler is Test {
    HiraEscrowVault public vault;
    MockStablecoin public usdc;

    address public payer;
    address public payee;
    address public arbiter;
    address public owner;
    address public treasury;

    bytes32[] public escrowIds;
    uint256 public ghostTotalFunded;
    uint256 public ghostTotalFeesWithdrawn;

    constructor(
        HiraEscrowVault _vault,
        MockStablecoin _usdc,
        address _payer,
        address _payee,
        address _arbiter,
        address _owner,
        address _treasury
    ) {
        vault = _vault;
        usdc = _usdc;
        payer = _payer;
        payee = _payee;
        arbiter = _arbiter;
        owner = _owner;
        treasury = _treasury;
    }

    function createAndFund(uint96 rawAmt0, uint96 rawAmt1, uint256 saltSeed) external {
        if (escrowIds.length >= 12) return;
        uint256 a0 = bound(uint256(rawAmt0), 10e6, 5_000e6);
        uint256 a1 = bound(uint256(rawAmt1), 10e6, 5_000e6);

        uint256[] memory amounts = new uint256[](2);
        amounts[0] = a0;
        amounts[1] = a1;
        uint64[] memory dueDates = new uint64[](2);
        dueDates[0] = 0;
        dueDates[1] = 0;

        vm.startPrank(payer);
        bytes32 id = vault.createEscrow(
            IHiraEscrowVault.CreateEscrowParams({
                salt: keccak256(abi.encode(saltSeed, escrowIds.length)),
                payee: payee,
                token: address(usdc),
                fundingMode: IHiraEscrowVault.FundingMode.SEQUENTIAL_PER_MILESTONE,
                reviewWindowSeconds: 7 days,
                disputeResponseWindowSeconds: 5 days,
                maxRevisions: 2,
                contractSpecHash: keccak256("inv-spec"),
                milestoneAmounts: amounts,
                milestoneDueDates: dueDates
            })
        );
        usdc.mint(payer, a0 + a1);
        usdc.approve(address(vault), a0 + a1);
        uint8[] memory idx = new uint8[](2);
        idx[0] = 0;
        idx[1] = 1;
        vault.fundMilestones(id, idx);
        vm.stopPrank();

        escrowIds.push(id);
        ghostTotalFunded += a0 + a1;
    }

    function deliver(uint256 escrowSeed, uint8 mIdx) external {
        if (escrowIds.length == 0) return;
        bytes32 id = escrowIds[escrowSeed % escrowIds.length];
        uint8 idx = mIdx % 2;
        vm.prank(payee);
        try vault.submitDeliverable(id, idx, keccak256(abi.encode("deliv", escrowSeed))) {} catch {}
    }

    function requestRevision(uint256 escrowSeed, uint8 mIdx) external {
        if (escrowIds.length == 0) return;
        bytes32 id = escrowIds[escrowSeed % escrowIds.length];
        uint8 idx = mIdx % 2;
        vm.prank(payer);
        try vault.requestRevision(id, idx, keccak256("rev")) {} catch {}
    }

    function approve(uint256 escrowSeed, uint8 mIdx) external {
        if (escrowIds.length == 0) return;
        bytes32 id = escrowIds[escrowSeed % escrowIds.length];
        uint8 idx = mIdx % 2;
        vm.prank(payer);
        try vault.approveMilestone(id, idx) {} catch {}
    }

    function warpAndAutoRelease(uint256 escrowSeed, uint8 mIdx) external {
        if (escrowIds.length == 0) return;
        bytes32 id = escrowIds[escrowSeed % escrowIds.length];
        uint8 idx = mIdx % 2;
        vm.warp(block.timestamp + 7 days + 1);
        try vault.claimAutoRelease(id, idx) {} catch {}
    }

    function disputeAndMutualSplit(uint256 escrowSeed, uint8 mIdx, uint16 rawBps) external {
        if (escrowIds.length == 0) return;
        bytes32 id = escrowIds[escrowSeed % escrowIds.length];
        uint8 idx = mIdx % 2;
        uint16 bps = uint16(bound(uint256(rawBps), 0, 10_000));

        vm.prank(payer);
        try vault.openDispute(id, idx, keccak256("disp")) {} catch {}

        vm.prank(payer);
        try vault.proposeMutualSplit(id, idx, bps) {
            IHiraEscrowVault.DisputeData memory d = vault.getDispute(id, idx);
            vm.prank(payee);
            try vault.acceptMutualSplit(id, idx, bps, d.splitProposalNonce) {} catch {}
        } catch {}
    }

    function disputeAndArbiterRule(uint256 escrowSeed, uint8 mIdx, uint16 rawBps) external {
        if (escrowIds.length == 0) return;
        bytes32 id = escrowIds[escrowSeed % escrowIds.length];
        uint8 idx = mIdx % 2;
        uint16 bps = uint16(bound(uint256(rawBps), 0, 10_000));

        vm.prank(payee);
        try vault.openDispute(id, idx, keccak256("disp2")) {} catch {}

        vm.prank(payee);
        try vault.escalateToArbiter(id, idx) {} catch {}

        vm.prank(arbiter);
        try vault.resolveDispute(id, idx, bps, keccak256("ruling")) {} catch {}
    }

    function withdrawFees() external {
        uint256 fees = vault.accruedFees(address(usdc));
        if (fees == 0) return;
        vm.prank(owner);
        vault.withdrawProtocolFees(address(usdc), treasury);
        ghostTotalFeesWithdrawn += fees;
    }
}

contract HiraEscrowInvariantTest is StdInvariant, Test {
    HiraEscrowVault internal vault;
    MockStablecoin internal usdc;
    EscrowHandler internal handler;

    address internal owner = makeAddr("owner");
    address internal guardian = makeAddr("guardian");
    address internal treasury = makeAddr("treasury");
    address internal arbiter = makeAddr("arbiter");
    address internal payer = makeAddr("payer");
    address internal payee = makeAddr("payee");

    function setUp() public {
        vault = new HiraEscrowVault(owner, guardian, treasury, arbiter, 50, 200);
        usdc = new MockStablecoin("USD Coin", "USDC", 6);
        handler = new EscrowHandler(
            vault,
            usdc,
            payer,
            payee,
            arbiter,
            owner,
            treasury
        );
        targetContract(address(handler));
    }

    function invariant_VaultSolvencyExact() public view {
        uint256 actualBalance = usdc.balanceOf(address(vault));
        uint256 accounted = vault.totalLocked(address(usdc)) +
            vault.totalClaimable(address(usdc)) +
            vault.accruedFees(address(usdc));
        assertEq(actualBalance, accounted);
    }

    function invariant_TotalValueConserved() public view {
        uint256 allHeld = usdc.balanceOf(address(vault)) +
            usdc.balanceOf(payer) +
            usdc.balanceOf(payee) +
            usdc.balanceOf(arbiter) +
            usdc.balanceOf(treasury);
        assertEq(allHeld, handler.ghostTotalFunded());
    }
}
