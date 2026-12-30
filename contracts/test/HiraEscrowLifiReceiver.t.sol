// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Test } from "forge-std/Test.sol";
import { HiraEscrowVault } from "../src/HiraEscrowVault.sol";
import { HiraEscrowLifiReceiver } from "../src/HiraEscrowLifiReceiver.sol";
import { IHiraEscrowVault } from "../src/interfaces/IHiraEscrowVault.sol";
import { MockStablecoin } from "./mocks/MockTokens.sol";

contract HiraEscrowLifiReceiverTest is Test {
    HiraEscrowVault internal vault;
    HiraEscrowLifiReceiver internal receiver;
    MockStablecoin internal usdc;

    address internal owner = makeAddr("owner");
    address internal guardian = makeAddr("guardian");
    address internal treasury = makeAddr("treasury");
    address internal arbiter = makeAddr("arbiter");
    address internal payer = makeAddr("payer");
    address internal payee = makeAddr("payee");
    address internal lifiExecutor = makeAddr("lifiExecutor");

    function setUp() public {
        vault = new HiraEscrowVault(owner, guardian, treasury, arbiter, 50, 200);
        receiver = new HiraEscrowLifiReceiver(address(vault));
        usdc = new MockStablecoin("USD Coin", "USDC", 6);
        usdc.mint(lifiExecutor, 50_000e6);
        usdc.mint(payer, 50_000e6);
    }

    function _createSequentialEscrow() internal returns (bytes32 escrowId) {
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 1_000e6;
        amounts[1] = 2_000e6;
        uint64[] memory dueDates = new uint64[](2);
        dueDates[0] = 0;
        dueDates[1] = 0;

        vm.prank(payer);
        escrowId = vault.createEscrow(
            IHiraEscrowVault.CreateEscrowParams({
                salt: keccak256("bridge-escrow-1"),
                payee: payee,
                token: address(usdc),
                fundingMode: IHiraEscrowVault.FundingMode.SEQUENTIAL_PER_MILESTONE,
                reviewWindowSeconds: 7 days,
                disputeResponseWindowSeconds: 5 days,
                maxRevisions: 2,
                contractSpecHash: keccak256("spec"),
                milestoneAmounts: amounts,
                milestoneDueDates: dueDates
            })
        );
    }

    function test_BridgeDeposit_ExactAndSurplusRefundedToPayer() public {
        bytes32 escrowId = _createSequentialEscrow();
        uint256 payerBefore = usdc.balanceOf(payer);

        uint8[] memory idx = new uint8[](1);
        idx[0] = 0;

        // LI.FI bridged 1,015 USDC (15 USDC positive slippage surplus)
        vm.startPrank(lifiExecutor);
        usdc.approve(address(receiver), 1_015e6);
        receiver.depositFromBridge(escrowId, idx, address(usdc), 1_015e6, payer);
        vm.stopPrank();

        assertEq(
            uint8(vault.getMilestone(escrowId, 0).status),
            uint8(IHiraEscrowVault.MilestoneStatus.FUNDED)
        );
        assertEq(vault.totalLocked(address(usdc)), 1_000e6);
        assertEq(usdc.balanceOf(payer), payerBefore + 15e6);
        assertEq(usdc.balanceOf(address(receiver)), 0);
    }

    function test_BridgeDeposit_RaceConditionAlreadyFunded_FullRefund() public {
        bytes32 escrowId = _createSequentialEscrow();
        uint8[] memory idx = new uint8[](1);
        idx[0] = 0;

        // Payer already funded same-chain while cross-chain bridge was in transit
        vm.startPrank(payer);
        usdc.approve(address(vault), 1_000e6);
        vault.fundMilestones(escrowId, idx);
        vm.stopPrank();

        uint256 payerBefore = usdc.balanceOf(payer);

        // Bridge lands late: must NOT trap funds and must refund 100% to payer
        vm.startPrank(lifiExecutor);
        usdc.transfer(address(receiver), 1_005e6);
        receiver.depositFromBridge(escrowId, idx, address(usdc), 1_005e6, payer);
        vm.stopPrank();

        assertEq(usdc.balanceOf(payer), payerBefore + 1_005e6);
        assertEq(usdc.balanceOf(address(receiver)), 0);
    }

    function test_BridgeDeposit_EscrowCancelledInTransit_FullRefund() public {
        bytes32 escrowId = _createSequentialEscrow();
        vm.prank(payer);
        vault.cancelUnfundedEscrow(escrowId);

        uint256 payerBefore = usdc.balanceOf(payer);
        uint8[] memory idx = new uint8[](1);
        idx[0] = 0;

        vm.startPrank(lifiExecutor);
        usdc.approve(address(receiver), 1_000e6);
        receiver.depositFromBridge(escrowId, idx, address(usdc), 1_000e6, payer);
        vm.stopPrank();

        assertEq(usdc.balanceOf(payer), payerBefore + 1_000e6);
        assertEq(usdc.balanceOf(address(receiver)), 0);
    }
}
