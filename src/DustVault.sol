// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20 {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @title DustVault
/// @notice Minimal share-based vault (ERC-4626 style) written to demonstrate two real
///         accounting hazards:
///           1. Share inflation - shares mint with floor rounding and there are no virtual
///              or dead shares, so the first real depositor can be drained.
///           2. Dust - withdrawals round down, so residue gets stranded in the vault.
/// @dev Educational PoC. Never deploy with real funds.
contract DustVault {
    IERC20 public immutable asset;

    uint256 public totalShares;
    mapping(address => uint256) public sharesOf;

    event Deposit(address indexed user, uint256 assets, uint256 shares);
    event Withdraw(address indexed user, uint256 shares, uint256 assets);

    constructor(IERC20 _asset) {
        asset = _asset;
    }

    function totalAssets() public view returns (uint256) {
        return asset.balanceOf(address(this));
    }

    /// @notice Shares minted for a deposit - floor rounding.
    function previewDeposit(uint256 assets) public view returns (uint256) {
        uint256 ts = totalShares;
        uint256 ta = totalAssets();
        if (ts == 0 || ta == 0) {
            return assets; // 1:1 bootstrap
        }
        return (assets * ts) / ta;
    }

    /// @notice Assets returned for a share amount - floor rounding.
    function previewWithdraw(uint256 shares) public view returns (uint256) {
        uint256 ts = totalShares;
        if (ts == 0) {
            return 0;
        }
        return (shares * totalAssets()) / ts;
    }

    function deposit(uint256 assets) external returns (uint256 shares) {
        require(assets > 0, "ZERO_ASSETS");
        shares = previewDeposit(assets);
        totalShares += shares;
        sharesOf[msg.sender] += shares;
        emit Deposit(msg.sender, assets, shares);
        require(asset.transferFrom(msg.sender, address(this), assets), "TRANSFER_FROM");
    }

    function withdraw(uint256 shares) external returns (uint256 assets) {
        require(sharesOf[msg.sender] >= shares, "INSUFFICIENT_SHARES");
        assets = previewWithdraw(shares);
        sharesOf[msg.sender] -= shares;
        totalShares -= shares;
        emit Withdraw(msg.sender, shares, assets);
        require(asset.transfer(msg.sender, assets), "TRANSFER");
    }
}
