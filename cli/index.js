#!/usr/bin/env node
/**
 * vault-dustwatch — read-only invariant monitor for share-based (ERC-4626 style) vaults.
 *
 * It reconstructs every holder's share balance from Deposit/Withdraw events, converts
 * those shares to assets with the vault's own maths, and compares the result with the
 * assets actually sitting in the contract. Anything left over is either stranded dust or
 * a sign that the share price has drifted away from the accounting.
 *
 * Usage:
 *   node cli/index.js --vault 0xVault --rpc https://ethereum-sepolia-rpc.publicnode.com --from-block 0
 *
 * No dependencies: plain JSON-RPC over fetch.
 */

const TOPIC_DEPOSIT = '0x90890809c654f11d6e72a28fa60149770a0d11ec6c92319d6ceb2bb0a4ea1a15';
const TOPIC_WITHDRAW = '0xf279e6a1f5e320cca91135676d9cb6e44ca8a08c0b88342bcdb1144f6511b568';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  return process.argv[i + 1];
}

const VAULT = arg('vault');
const RPC = arg('rpc', 'https://ethereum-sepolia-rpc.publicnode.com');
const FROM_BLOCK = Number(arg('from-block', '0'));

if (!VAULT) {
  console.error('usage: node cli/index.js --vault <address> [--rpc <url>] [--from-block <n>]');
  process.exit(1);
}

let id = 0;
async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error.message}`);
  return json.result;
}

const word = (hex, i) => BigInt('0x' + hex.slice(2 + i * 64, 2 + (i + 1) * 64));

async function main() {
  const latest = Number(await rpc('eth_blockNumber', []));
  // public RPCs cap eth_getLogs ranges, so walk the chain in windows
  const WINDOW = 45_000;
  const logs = [];
  for (let from = FROM_BLOCK; from <= latest; from += WINDOW) {
    const to = Math.min(from + WINDOW - 1, latest);
    const batch = await rpc('eth_getLogs', [{
      address: VAULT,
      fromBlock: '0x' + from.toString(16),
      toBlock: '0x' + to.toString(16),
      topics: [[TOPIC_DEPOSIT, TOPIC_WITHDRAW]],
    }]);
    logs.push(...batch);
  }

  const shares = new Map();
  const deposited = new Map();
  for (const log of logs) {
    const user = '0x' + log.topics[1].slice(26);
    if (log.topics[0] === TOPIC_DEPOSIT) {
      const assets = word(log.data, 0);
      const minted = word(log.data, 1);
      shares.set(user, (shares.get(user) ?? 0n) + minted);
      deposited.set(user, (deposited.get(user) ?? 0n) + assets);
    } else {
      const burned = word(log.data, 0);
      shares.set(user, (shares.get(user) ?? 0n) - burned);
    }
  }

  const totalAssets = BigInt(await rpc('eth_call', [{ to: VAULT, data: '0x01e1d114' }, 'latest'])); // totalAssets()
  const totalShares = BigInt(await rpc('eth_call', [{ to: VAULT, data: '0x3a98ef39' }, 'latest'])); // totalShares()

  console.log(`vault        ${VAULT}`);
  console.log(`block        ${latest}`);
  console.log(`totalAssets  ${totalAssets}`);
  console.log(`totalShares  ${totalShares}`);
  console.log(`share price  ${totalShares > 0n ? Number(totalAssets) / Number(totalShares) : 0}`);
  console.log('');

  let claimable = 0n;
  const rows = [];
  const users = new Set([...shares.keys(), ...deposited.keys()]);
  for (const user of users) {
    const sh = shares.get(user) ?? 0n;
    const net = deposited.get(user) ?? 0n;
    // a holder who deposited but received zero shares is exactly the victim we hunt
    if (sh <= 0n && net <= 0n) continue;
    const assets = totalShares > 0n ? (sh * totalAssets) / totalShares : 0n;
    claimable += assets;
    rows.push({ user, shares: sh, assets, net });
  }
  rows.sort((a, b) => Number(b.shares - a.shares));

  for (const r of rows) {
    const pnl = r.assets - r.net;
    console.log(
      `${r.user}  shares=${r.shares}  claimable=${r.assets}  netDeposit=${r.net}  pnl=${pnl}`
    );
  }

  const dust = totalAssets - claimable;
  const victims = rows.filter((r) => r.assets < r.net);

  console.log('');
  console.log(`dust / unclaimable : ${dust}`);
  console.log(`holders            : ${rows.length}`);
  console.log(`underwater holders : ${victims.length}`);

  const vulnerable = totalShares > 0n && totalShares < 1_000_000n && totalAssets > totalShares;
  if (victims.length > 0) {
    console.log('RESULT: INVARIANT BROKEN — a holder can no longer redeem what they put in');
    process.exitCode = 2;
  } else if (vulnerable) {
    console.log('RESULT: VULNERABLE — share supply is tiny relative to assets (inflation risk)');
    process.exitCode = 3;
  } else {
    console.log('RESULT: OK — claimable value matches the vault balance');
  }
}

main().catch((err) => {
  console.error('error:', err.message);
  process.exit(1);
});
