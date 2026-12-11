import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { difficultyForNextBlock, findNonce } from "../src/block.js";
import { Chain } from "../src/chain.js";
import { canonicalJson } from "../src/canonical.js";
import { blockRewardMicros, faucetGrantMicros, loadCoinConfig } from "../src/config.js";
import { addressFromPrivate } from "../src/crypto.js";
import { parseTx, signTransfer } from "../src/tx.js";

const config = loadCoinConfig();
const faucetKey = config.faucetPrivateKey;
const minerKey = "11".repeat(32);
const otherKey = "22".repeat(32);
const thirdKey = "33".repeat(32);
const miner = addressFromPrivate(minerKey);
const other = addressFromPrivate(otherKey);
const third = addressFromPrivate(thirdKey);

function flipSignature(signature: string): string {
  const last = signature.at(-1) === "0" ? "1" : "0";
  return signature.slice(0, -1) + last;
}

test("coin name and symbol come from config/coin.json", () => {
  assert.ok(config.file);
  const raw = JSON.parse(fs.readFileSync(config.file!, "utf8")) as { name: string; symbol: string; note: string };
  assert.equal(config.name, raw.name);
  assert.equal(config.symbol, raw.symbol);
  assert.match(raw.note, /test/i);
  assert.equal(config.microsPerCoin > 0, true);
});

test("canonical json sorts keys and rejects fractions", () => {
  assert.equal(canonicalJson({ b: 1, a: "x" }), '{"a":"x","b":1}');
  assert.throws(() => canonicalJson({ n: 1.5 }), /non-integer/);
});

test("genesis is difficulty 2 and funds the faucet", () => {
  const chain = Chain.open(config);
  const genesis = chain.blockList()[0]!;
  assert.equal(genesis.index, 0);
  assert.equal(genesis.difficulty, 2);
  assert.equal(genesis.reward, 0);
  assert.ok(genesis.hash.startsWith("00"));
  assert.equal(chain.balance(chain.faucetAddress()), faucetGrantMicros(config));
  assert.equal(chain.balance(miner), 0);
});

test("difficulty moves toward a 10 second block and stays in range", () => {
  const fast = [0, 1_000, 2_000, 3_000, 4_000].map((timestamp, index) => ({
    index,
    timestamp,
    difficulty: 2,
  }));
  assert.equal(difficultyForNextBlock(fast), 6);
  const slow = [0, 100_000, 200_000, 300_000, 400_000].map((timestamp, index) => ({
    index,
    timestamp,
    difficulty: 2,
  }));
  assert.equal(difficultyForNextBlock(slow), 1);
  const steady = [0, 12_500, 25_000, 37_500, 50_000].map((timestamp, index) => ({
    index,
    timestamp,
    difficulty: 2,
  }));
  assert.equal(difficultyForNextBlock(steady), 2);
  assert.equal(difficultyForNextBlock(fast.slice(0, 4)), 2);
  const stuck = [0, 0, 0, 0, 0].map((timestamp, index) => ({ index, timestamp, difficulty: 3 }));
  assert.equal(difficultyForNextBlock(stuck), 6);
});

test("bad signature is rejected", async () => {
  const chain = Chain.open(config);
  const tx = signTransfer(faucetKey, { to: other, amount: 1_000, nonce: 0, timestamp: 1 });
  const bad = { ...tx, signature: flipSignature(tx.signature) };
  const rejected = chain.addTx(bad);
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.equal(rejected.error, "bad signature");
  assert.equal(chain.mempoolTxs().length, 0);

  const genesis = chain.blockList()[0]!;
  const found = await findNonce({
    index: 1,
    timestamp: 1,
    prevHash: genesis.hash,
    difficulty: genesis.difficulty,
    miner,
    reward: blockRewardMicros(config),
    txs: [bad],
  });
  assert.equal(found.kind, "found");
  if (found.kind !== "found") return;
  const adopted = chain.considerBlocks([genesis, found.block]);
  assert.equal(adopted.adopted, false);
  assert.equal(adopted.reason, "bad signature");
  assert.equal(chain.height, 0);
});

test("reference transfer matches the published test vector", () => {
  const to = addressFromPrivate("22".repeat(32));
  const tx = signTransfer(faucetKey, { to, amount: 1_000_000, nonce: 0, timestamp: 0 });
  assert.equal(canonicalJson({
    amount: tx.amount,
    from: tx.from,
    nonce: tx.nonce,
    publicKey: tx.publicKey,
    timestamp: tx.timestamp,
    to: tx.to,
  }), '{"amount":1000000,"from":"liam1f212909096140ba6fa692bd8b2684b4192ed878b","nonce":0,"publicKey":"026a04ab98d9e4774ad806e302dddeb63bea16b5cb5f223ee77478e861bb583eb3","timestamp":0,"to":"liam14c98afd617dc61c12995e7cd96067f2c4c29fd97"}');
  assert.equal(tx.id, "4c3292e10f4189d4bc28f9dd466889cb8f8a368763de4b8ecc22248530135462");
  assert.equal(tx.signature, "19336f757da530dc6842b277c360bef760caf55f64a5182b1698defc2f4afbd65649a624217504985ed9a51c408a15ef1a8d1993ffb15b8549dec34ac0b64872");
  assert.equal(parseTx(tx).ok, true);
});

test("tx hash mismatch is rejected", () => {
  const tx = signTransfer(faucetKey, { to: other, amount: 1_000, nonce: 0, timestamp: 1 });
  const parsed = parseTx({ ...tx, id: "0".repeat(64) });
  assert.equal(parsed.ok, false);
  if (!parsed.ok) assert.equal(parsed.error, "tx hash mismatch");
});

test("double spend is rejected and conflicts leave the mempool", async () => {
  const chain = Chain.open(config);
  const grant = faucetGrantMicros(config);
  const first = signTransfer(faucetKey, { to: other, amount: grant, nonce: 0, timestamp: 1 });
  const second = signTransfer(faucetKey, { to: third, amount: grant, nonce: 0, timestamp: 2 });
  assert.equal(chain.addTx(first).ok, true);
  const conflict = chain.addTx(second);
  assert.equal(conflict.ok, false);
  if (!conflict.ok) assert.equal(conflict.error, "double spend");

  const overspend = signTransfer(faucetKey, { to: other, amount: grant + 1, nonce: 0, timestamp: 3 });
  const tooMuch = Chain.open(config).addTx(overspend);
  assert.equal(tooMuch.ok, false);
  if (!tooMuch.ok) assert.equal(tooMuch.error, "double spend");

  const genesis = chain.blockList()[0]!;
  const packed = await findNonce({
    index: 1,
    timestamp: 2,
    prevHash: genesis.hash,
    difficulty: genesis.difficulty,
    miner,
    reward: blockRewardMicros(config),
    txs: [first, second],
  });
  assert.equal(packed.kind, "found");
  if (packed.kind !== "found") return;
  const blocked = Chain.open(config).considerBlocks([genesis, packed.block]);
  assert.equal(blocked.adopted, false);
  assert.equal(blocked.reason, "double spend");

  const rival = Chain.open(config);
  assert.equal(rival.addTx(second).ok, true);
  const mined = await rival.mine(miner);
  assert.equal(mined.txs.length, 1);
  assert.equal(mined.txs[0]!.id, second.id);
  const replaced = chain.considerBlocks(rival.blockList());
  assert.equal(replaced.adopted, true);
  assert.equal(chain.mempoolTxs().some((tx) => tx.id === first.id), false);
  assert.equal(chain.balance(third), grant);
  assert.equal(chain.balance(chain.faucetAddress()), 0);

  const replay = chain.addTx(second);
  assert.equal(replay.ok, true);
  if (replay.ok) assert.equal(replay.duplicate, true);
  const again = chain.addTx({ ...first, id: undefined });
  assert.equal(again.ok, false);
  if (!again.ok) assert.equal(again.error, "double spend");
});

test("tampered block is rejected", async () => {
  const chain = Chain.open(config);
  await chain.mine(miner);
  const honest = Chain.open(config);
  await honest.mine(miner);
  await honest.mine(other);
  const tampered = honest.blockList();
  const tip = tampered[tampered.length - 1]!;
  tip.nonce += 1;
  const rejected = chain.considerBlocks(tampered);
  assert.equal(rejected.adopted, false);
  assert.equal(rejected.reason, "tampered block");
  assert.equal(chain.height, 1);

  const brokenLink = honest.blockList();
  const searched = await findNonce({
    index: 1,
    timestamp: 5,
    prevHash: "0".repeat(64),
    difficulty: 2,
    miner,
    reward: blockRewardMicros(config),
    txs: [],
  });
  assert.equal(searched.kind, "found");
  if (searched.kind !== "found") return;
  brokenLink[1] = searched.block;
  const unlinked = Chain.open(config).considerBlocks(brokenLink);
  assert.equal(unlinked.adopted, false);
  assert.equal(unlinked.reason, "bad previous hash");
});

test("a longer valid chain replaces a shorter one", async () => {
  const short = Chain.open(config);
  const long = Chain.open(config);
  await short.mine(miner);
  await long.mine(miner);
  const sameLength = short.considerBlocks(long.blockList());
  assert.equal(sameLength.adopted, false);
  assert.equal(sameLength.reason, "not longer");
  assert.equal(short.height, 1);

  await long.mine(other);
  const tx = signTransfer(faucetKey, { to: third, amount: 7, nonce: 0, timestamp: 9 });
  assert.equal(long.addTx(tx).ok, true);
  const included = await long.mine(miner);
  assert.equal(included.txs.some((item) => item.id === tx.id), true);

  const adopted = short.considerBlocks(long.blockList());
  assert.equal(adopted.adopted, true);
  assert.equal(adopted.reason, "longer valid chain");
  assert.equal(short.height, long.height);
  assert.equal(short.tipHash, long.tipHash);
  assert.equal(short.balance(third), 7);
  assert.equal(short.balance(miner), blockRewardMicros(config) * 2);
  assert.equal(short.balance(other), blockRewardMicros(config));

  const evil = long.blockList();
  evil[1]!.reward += 1;
  const fresh = Chain.open(config);
  await fresh.mine(miner);
  const refused = fresh.considerBlocks(evil);
  assert.equal(refused.adopted, false);
  assert.equal(fresh.height, 1);
  assert.notEqual(fresh.tipHash, long.tipHash);
});

test("mining pays the reward and clears included transactions", async () => {
  const chain = Chain.open(config);
  const tx = signTransfer(faucetKey, { to: other, amount: 42, nonce: 0, timestamp: 4 });
  assert.equal(chain.addTx(tx).ok, true);
  const block = await chain.mine(miner);
  assert.equal(block.reward, blockRewardMicros(config));
  assert.equal(block.txs.length, 1);
  assert.equal(chain.mempoolTxs().length, 0);
  assert.equal(chain.balance(miner), blockRewardMicros(config));
  assert.equal(chain.balance(other), 42);
  assert.equal(chain.nonce(chain.faucetAddress()), 1);
});

test("a node reloads the chain it stored", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "minerva-chain-"));
  try {
    const chain = Chain.open(config, dir);
    await chain.mine(miner);
    const reloaded = Chain.open(config, dir);
    assert.equal(reloaded.height, 1);
    assert.equal(reloaded.tipHash, chain.tipHash);
    assert.equal(reloaded.balance(miner), blockRewardMicros(config));
    fs.writeFileSync(path.join(dir, "chain.json"), JSON.stringify({ blocks: [{ index: 0, txs: [] }] }));
    assert.throws(() => Chain.open(config, dir), /stored chain rejected/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
