// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {QSeal402} from "../src/QSeal402.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {Vm} from "../test/TestBase.sol";

/// @notice Deploys QSeal402 to QDay Aevum Testnet (Chain ID 44005) using live tUSD8 by default.
contract DeployQSeal402 {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    // Verified QDay Aevum Testnet tUSD8 address (6 decimals)
    address internal constant AEVUM_TUSD8 = 0x456569838f1d43009A91ebA4263147Afd7233483;

    function run() external returns (QSeal402 qseal) {
        address tokenAddress = vm.envOr("TUSD8_ADDRESS", AEVUM_TUSD8);
        bytes32 initialPqKeyHash = vm.envOr("PROVIDER_PQ_KEY_HASH", bytes32(0));
        string memory metadataUri = vm.envOr("PROVIDER_METADATA_URI", string("https://qseal402.qday.dev/provider.json"));

        uint256 deployerKey = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (deployerKey != 0) {
            vm.startBroadcast(deployerKey);
        } else {
            vm.startBroadcast();
        }

        qseal = new QSeal402(tokenAddress);

        if (initialPqKeyHash != bytes32(0)) {
            qseal.registerProvider(initialPqKeyHash, metadataUri);
        }

        vm.stopBroadcast();
    }
}

/// @notice Deploys MockTUSD8 + QSeal402 to a local Anvil chain and funds the test agent.
contract DeployLocal {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));

    function run() external returns (MockTUSD8 tusd8, QSeal402 qseal) {
        address agentAddress = vm.envOr("AGENT_ADDRESS", address(0x70997970C51812dc3A010C7d01b50e0d17dc79C8));
        bytes32 initialPqKeyHash = vm.envOr("PROVIDER_PQ_KEY_HASH", bytes32(0));

        vm.startBroadcast();
        tusd8 = new MockTUSD8();
        qseal = new QSeal402(address(tusd8));
        tusd8.mint(agentAddress, 500_000_000); // 500 tUSD8
        if (initialPqKeyHash != bytes32(0)) {
            qseal.registerProvider(initialPqKeyHash, "http://127.0.0.1:4020/provider.json");
        }
        vm.stopBroadcast();
    }
}
