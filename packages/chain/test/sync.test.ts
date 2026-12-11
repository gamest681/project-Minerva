import assert from "node:assert/strict";
import test from "node:test";
import { blockRewardMicros, loadCoinConfig } from "../src/config.js";
import { addressFromPrivate } from "../src/crypto.js";
import { startNode, type RunningNode } from "../src/node.js";
import { signTransfer } from "../src/tx.js";

const config = loadCoinConfig();
const miner = addressFromPrivate("44".repeat(32));
const recipient = addressFromPrivate("55".repeat(32));

async function getJson(port: number, pathname: string): Promise<Record<string, unknown>> {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(response.status, 200, `${pathname} ${JSON.stringify(body)}`);
  return body;
}

async function postJson(port: number, pathname: string, payload: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}

async function waitFor(label: string, check: () => Promise<boolean>): Promise<void> {
  const start = Date.now();
  let last = "";
  while (Date.now() - start < 15_000) {
    try {
      if (await check()) return;
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timed out waiting for ${label}${last ? `: ${last}` : ""}`);
}

test("three nodes mine, sync, and agree on the longest chain", { timeout: 40_000 }, async () => {
  const quiet = () => {};
  const nodes: RunningNode[] = [];
  try {
    const first = await startNode({ config, rpcPort: 0, p2pPort: 0, peers: [], host: "127.0.0.1", log: quiet });
    const second = await startNode({
      config,
      rpcPort: 0,
      p2pPort: 0,
      peers: [`ws://127.0.0.1:${first.p2pPort}`],
      host: "127.0.0.1",
      log: quiet,
    });
    const third = await startNode({
      config,
      rpcPort: 0,
      p2pPort: 0,
      peers: [`ws://127.0.0.1:${first.p2pPort}`, `ws://127.0.0.1:${second.p2pPort}`],
      host: "127.0.0.1",
      log: quiet,
    });
    nodes.push(first, second, third);
    first.connect([`ws://127.0.0.1:${second.p2pPort}`, `ws://127.0.0.1:${third.p2pPort}`]);

    const health = await getJson(first.rpcPort, "/health");
    const coin = health.coin as { name: string; symbol: string };
    assert.equal(health.brand, "Minerva");
    assert.equal(health.network, "test");
    assert.equal(coin.name, config.name);
    assert.equal(coin.symbol, config.symbol);
    assert.equal(JSON.stringify(health).includes(config.faucetPrivateKey), false);

    await waitFor("peers", async () => {
      const counts = await Promise.all(nodes.map((node) => getJson(node.rpcPort, "/health")));
      return counts.every((item) => Number(item.peerCount) >= 1);
    });

    const mined = await postJson(first.rpcPort, "/mine", { address: miner });
    assert.equal(mined.status, 200);
    const block = mined.body.block as { hash: string; index: number };
    assert.equal(block.index, 1);

    await waitFor("height 1", async () => {
      const chains = await Promise.all(nodes.map((node) => getJson(node.rpcPort, "/chain")));
      return chains.every((item) => item.tip === block.hash && item.height === 1);
    });

    const tx = signTransfer(config.faucetPrivateKey, {
      to: recipient,
      amount: 5 * config.microsPerCoin,
      nonce: 0,
      timestamp: 1_700_000_000_000,
    });
    const posted = await postJson(second.rpcPort, "/tx", tx);
    assert.equal(posted.status, 200);
    assert.equal(posted.body.id, tx.id);

    const bad = await postJson(first.rpcPort, "/tx", { ...tx, signature: `${"ab".repeat(64)}` });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "bad signature");

    await waitFor("mempool relay", async () => {
      const pool = await getJson(third.rpcPort, "/mempool");
      const txs = pool.txs as { id: string }[];
      return txs.some((item) => item.id === tx.id);
    });

    const secondBlock = await postJson(third.rpcPort, "/mine", { address: miner });
    assert.equal(secondBlock.status, 200);
    const tip = (secondBlock.body.block as { hash: string }).hash;

    await waitFor("shared tip", async () => {
      const chains = await Promise.all(nodes.map((node) => getJson(node.rpcPort, "/chain")));
      const balances = await Promise.all(nodes.map((node) => getJson(node.rpcPort, `/balance/${recipient}`)));
      const rewards = await Promise.all(nodes.map((node) => getJson(node.rpcPort, `/balance/${miner}`)));
      return (
        chains.every((item) => item.tip === tip && item.height === 2) &&
        balances.every((item) => item.balance === 5 * config.microsPerCoin) &&
        rewards.every((item) => item.balance === blockRewardMicros(config) * 2)
      );
    });

    const late = await startNode({
      config,
      rpcPort: 0,
      p2pPort: 0,
      peers: [`ws://127.0.0.1:${first.p2pPort}`],
      host: "127.0.0.1",
      log: quiet,
    });
    nodes.push(late);
    await waitFor("late joiner", async () => {
      const chain = await getJson(late.rpcPort, "/chain");
      return chain.tip === tip && chain.height === 2;
    });

    const peers = await getJson(first.rpcPort, "/peers");
    assert.ok(Array.isArray(peers.peers));
    const blockBody = await getJson(second.rpcPort, `/blocks/${tip}`);
    assert.equal(blockBody.hash, tip);
  } finally {
    await Promise.all(nodes.map((node) => node.stop()));
  }
});
