# vault-dustwatch

A tiny, deliberately vulnerable share-based vault plus a read-only monitor that detects
when a vault's accounting stops matching its assets.

Built as a security PoC: it reproduces the **first-depositor share inflation** attack and
gives you a CLI to check any ERC-4626 style vault for the same preconditions.

> Educational only. The contracts are intentionally unsafe. Never deploy them with real funds.

## What is here

| Path | Purpose |
|---|---|
| `src/MockUSD.sol` | 6-decimal test ERC-20 with an open mint |
| `src/DustVault.sol` | Minimal vault with the vulnerable share maths |
| `test/DustVault.t.sol` | 4 tests: happy path, inflation attack, stranded assets, solvency invariant |
| `script/Deploy.s.sol` | Deploys MockUSD + DustVault to any EVM testnet |
| `cli/index.js` | Dependency-free monitor: rebuilds holders from events, compares claimable vs assets |
| `docs/finding.md` | Write-up in bug-report form (summary, root cause, PoC, remediation) |

## Run the tests

```bash
forge test -vv
```

Expected:

```
[PASS] testAssetsStrandedWhenVaultEmpty()
[PASS] testHonestRoundTrip()
[PASS] testShareInflationStealsFirstDeposit()
[PASS] testSolvencyInvariant()
```

`testShareInflationStealsFirstDeposit` is the interesting one: the attacker deposits 1 wei,
donates 1000 USD, and the next 1000 USD deposit mints **zero shares**.

## Deploy to a testnet

```bash
export PRIVATE_KEY=0x...            # testnet burner key, never commit it
forge script script/Deploy.s.sol --rpc-url sepolia --broadcast
```

Copy the two printed addresses into `deployments/<network>.json`.

## Watch a vault

```bash
node cli/index.js --vault 0xVAULT --rpc https://ethereum-sepolia-rpc.publicnode.com --from-block 0
```

Output ends with one of:

- `RESULT: OK` — claimable value matches the vault balance
- `RESULT: VULNERABLE` — share supply is tiny relative to assets (inflation risk)
- `RESULT: INVARIANT BROKEN` — a holder can no longer redeem what they deposited

## Live deployment (Ethereum Sepolia)

| Contract | Address |
|---|---|
| MockUSD (test asset, 6 decimals) | [`0x50C2…9ace`](https://sepolia.etherscan.io/address/0x50C2DE840c53a5e17337f5E79b26d8E5Ec769ace) |
| DustVault | [`0x95B9…3841`](https://sepolia.etherscan.io/address/0x95B9c3BDab98be01f5944560C6b7639335D03841) |

Addresses and tx hashes are recorded in `deployments/ethereum-sepolia.json`.

## Screenshots

Test suite (local Foundry run):

![forge test](img/test-run.png)

Deployment on Sepolia:

![deployment](img/deploy-sepolia.png)

Monitor pointed at the live vault — one holder owns the whole share supply, so the CLI
flags the vault as vulnerable to share inflation:

![monitor](img/monitor-sepolia.png)

## Web dashboard

`web/index.html` is a single-file, dependency-free dashboard. Open it directly, or host it
anywhere static:

```bash
python -m http.server -d web 8080     # then open http://localhost:8080
```

It reads the vault over plain JSON-RPC, rebuilds holders from events, and shows one of three
states: `OK`, `VULNERABLE` (tiny share supply) or `INVARIANT BROKEN` (a holder is underwater).
Pass `?vault=0x…&rpc=…&from=<block>` to point it at another vault.

![dashboard](img/dashboard.png)

## Why this matters

Vaults are the most reused primitive in DeFi. A vault that mints shares with the wrong
rounding direction, or that lets the first depositor own the whole supply, can silently
transfer user funds. The monitor turns that abstract risk into a number you can watch.
