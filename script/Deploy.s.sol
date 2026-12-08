// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {MockUSD} from "../src/MockUSD.sol";
import {DustVault, IERC20} from "../src/DustVault.sol";

/// @notice Deploys a test asset (MockUSD) and the DustVault that holds it.
/// Usage:
///   forge script script/Deploy.s.sol --rpc-url sepolia --broadcast
/// PRIVATE_KEY is read from the environment; never hardcode it.
contract Deploy is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");

        vm.startBroadcast(pk);
        MockUSD usd = new MockUSD();
        DustVault vault = new DustVault(IERC20(address(usd)));
        vm.stopBroadcast();

        console.log("MockUSD  :", address(usd));
        console.log("DustVault:", address(vault));
        console.log("chainId  :", block.chainid);
    }
}
