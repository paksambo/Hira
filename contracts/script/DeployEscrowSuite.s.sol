// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import { Script, console2 } from "forge-std/Script.sol";
import { HiraEscrowVault } from "../src/HiraEscrowVault.sol";
import { HiraEscrowLifiReceiver } from "../src/HiraEscrowLifiReceiver.sol";

/**
 * @title DeployEscrowSuite
 * @notice Deterministic CREATE2 deployment for HiraEscrowVault and HiraEscrowLifiReceiver
 *         so contract addresses are identical across Base Sepolia, Base, Arbitrum,
 *         Polygon, BSC, and Ethereum when using identical constructor arguments & salt.
 *
 * Usage:
 *   forge script script/DeployEscrowSuite.s.sol:DeployEscrowSuite \
 *     --rpc-url base_sepolia --broadcast --verify
 */
contract DeployEscrowSuite is Script {
    bytes32 public constant VAULT_SALT = keccak256("hira.escrow.vault.v1");
    bytes32 public constant RECEIVER_SALT = keccak256("hira.escrow.lifi-receiver.v1");

    function run() external returns (HiraEscrowVault vault, HiraEscrowLifiReceiver receiver) {
        address owner = vm.envAddress("ESCROW_OWNER_ADDRESS");
        address guardian = vm.envAddress("ESCROW_GUARDIAN_ADDRESS");
        address treasury = vm.envAddress("ESCROW_TREASURY_ADDRESS");
        address defaultArbiter = vm.envAddress("ESCROW_ARBITER_ADDRESS");
        uint16 platformFeeBps = uint16(vm.envOr("ESCROW_PLATFORM_FEE_BPS", uint256(50)));
        uint16 arbiterFeeBps = uint16(vm.envOr("ESCROW_ARBITER_FEE_BPS", uint256(200)));

        vm.startBroadcast();

        vault = new HiraEscrowVault{ salt: VAULT_SALT }(
            owner,
            guardian,
            treasury,
            defaultArbiter,
            platformFeeBps,
            arbiterFeeBps
        );

        receiver = new HiraEscrowLifiReceiver{ salt: RECEIVER_SALT }(address(vault));

        vm.stopBroadcast();

        console2.log("Chain ID:", block.chainid);
        console2.log("HiraEscrowVault deployed at:", address(vault));
        console2.log("HiraEscrowLifiReceiver deployed at:", address(receiver));
    }
}
