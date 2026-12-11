import assert from "node:assert/strict";
import test from "node:test";
import { Chain } from "../src/chain.js";
import { faucetDripMicros, loadCoinConfig } from "../src/config.js";
import { addressFromPrivate } from "../src/crypto.js";
import { startNode, type RunningNode } from "../src/node.js";
import { signAction, signTransfer } from "../src/tx.js";

const config = loadCoinConfig();
const faucetKey = config.faucetPrivateKey;
const creatorKey = "66".repeat(32);
const buyerKey = "77".repeat(32);
const miner = addressFromPrivate("44".repeat(32));
const creator = addressFromPrivate(creatorKey);
const buyer = addressFromPrivate(buyerKey);

function flipSignature(signature: string): string {
  const last = signature.at(-1) === "0" ? "1" : "0";
  return signature.slice(0, -1) + last;
}

test("nft, share, and shop actions are signed chain transactions", async () => {
  const chain = Chain.open(config);
  assert.equal(chain.addTx(signTransfer(faucetKey, { to: creator, amount: faucetDripMicros(config), nonce: 0, timestamp: 1 })).ok, true);
  assert.equal(chain.addTx(signTransfer(faucetKey, { to: buyer, amount: faucetDripMicros(config), nonce: 1, timestamp: 2 })).ok, true);
  await chain.mine(miner);
  assert.equal(chain.balance(creator), faucetDripMicros(config));

  const mint = signAction(creatorKey, {
    type: "mint_nft",
    name: "Owl",
    description: "A test owl",
    imageUrl: "",
    nonce: 0,
    timestamp: 3,
  });
  const bad = chain.addTx({ ...mint, signature: flipSignature(mint.signature) });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.error, "bad signature");
  const replay = signAction(creatorKey, {
    type: "mint_nft",
    name: "Other",
    description: "",
    imageUrl: "",
    nonce: 0,
    timestamp: 4,
  });
  assert.equal(chain.addTx(mint).ok, true);
  const conflict = chain.addTx(replay);
  assert.equal(conflict.ok, false);
  if (!conflict.ok) assert.equal(conflict.error, "double spend");
  await chain.mine(miner);
  const nft = chain.nft(`nft-${mint.id.slice(0, 16)}`);
  assert.ok(nft);
  assert.equal(nft?.owner, creator);
  assert.equal(nft?.shareSupply, 0);

  const stranger = signAction(buyerKey, {
    type: "issue_shares",
    nftId: nft!.id,
    supply: 1000,
    nonce: 0,
    timestamp: 5,
  });
  const denied = chain.addTx(stranger);
  assert.equal(denied.ok, false);
  if (!denied.ok) assert.match(denied.error, /creator/);

  const issue = signAction(creatorKey, {
    type: "issue_shares",
    nftId: nft!.id,
    supply: 1000,
    nonce: 1,
    timestamp: 6,
  });
  assert.equal(chain.addTx(issue).ok, true);
  await chain.mine(miner);
  const opened = chain.market(nft!.id, creator);
  assert.equal(opened?.issued, true);
  const openPrice = opened!.spotPriceMicros;
  assert.ok(openPrice > 0);

  const again = signAction(creatorKey, {
    type: "issue_shares",
    nftId: nft!.id,
    supply: 1000,
    nonce: 2,
    timestamp: 7,
  });
  const second = chain.addTx(again);
  assert.equal(second.ok, false);

  const buy = signAction(creatorKey, {
    type: "buy_shares",
    nftId: nft!.id,
    coinMicros: 5_000_000,
    nonce: 2,
    timestamp: 8,
  });
  assert.equal(chain.addTx(buy).ok, true);
  await chain.mine(miner);
  const bought = chain.market(nft!.id, creator)!;
  assert.ok(bought.spotPriceMicros > openPrice);
  assert.ok(bought.shareBalance > 0);
  assert.equal(chain.balance(creator), faucetDripMicros(config) - 5_000_000);

  const unowned = signAction(buyerKey, {
    type: "sell_shares",
    nftId: nft!.id,
    shares: 1,
    nonce: 1,
    timestamp: 9,
  });
  const cannot = chain.addTx(unowned);
  assert.equal(cannot.ok, false);

  const sell = signAction(creatorKey, {
    type: "sell_shares",
    nftId: nft!.id,
    shares: bought.shareBalance,
    nonce: 3,
    timestamp: 10,
  });
  assert.equal(chain.addTx(sell).ok, true);
  await chain.mine(miner);
  const sold = chain.market(nft!.id, creator)!;
  assert.ok(sold.spotPriceMicros < bought.spotPriceMicros);
  assert.equal(sold.shareBalance, 0);
  assert.ok(chain.balance(creator) > faucetDripMicros(config) - 5_000_000);

  const shopTx = signAction(creatorKey, {
    type: "create_shop",
    name: "Shelf",
    description: "Test shop",
    nonce: 4,
    timestamp: 11,
  });
  assert.equal(chain.addTx(shopTx).ok, true);
  await chain.mine(miner);
  const shopId = `shop-${shopTx.id.slice(0, 16)}`;
  const list = signAction(creatorKey, {
    type: "list_nft",
    shopId,
    nftId: nft!.id,
    priceMicros: 2_000_000,
    nonce: 5,
    timestamp: 12,
  });
  assert.equal(chain.addTx(list).ok, true);
  await chain.mine(miner);
  const listingId = `list-${list.id.slice(0, 16)}`;
  const buyerBefore = chain.balance(buyer);
  const sellerBefore = chain.balance(creator);
  const purchase = signAction(buyerKey, {
    type: "buy_listing",
    listingId,
    nonce: 0,
    timestamp: 13,
  });
  assert.equal(chain.addTx(purchase).ok, true);
  await chain.mine(miner);
  assert.equal(chain.nft(nft!.id)?.owner, buyer);
  assert.equal(chain.nft(nft!.id)?.listed, false);
  assert.equal(chain.balance(buyer), buyerBefore - 2_000_000);
  assert.equal(chain.balance(creator), sellerBefore + 2_000_000);
});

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

test("three nodes agree on an NFT trade", { timeout: 40_000 }, async () => {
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
    await waitFor("peers", async () => {
      const counts = await Promise.all(nodes.map((node) => getJson(node.rpcPort, "/health")));
      return counts.every((item) => Number(item.peerCount) >= 1);
    });

    const drip = await postJson(first.rpcPort, "/faucet", { address: creator });
    assert.equal(drip.status, 200);
    const mined = await postJson(first.rpcPort, "/mine", { address: miner });
    assert.equal(mined.status, 200);

    const minted = await postJson(first.rpcPort, "/nft/mint", {
      name: "Lamp",
      description: "A test lamp",
      imageUrl: "",
      privateKey: creatorKey,
    });
    assert.equal(minted.status, 200, JSON.stringify(minted.body));
    const nftId = String(minted.body.id);
    const issued = await postJson(third.rpcPort, `/nfts/${nftId}/shares/issue`, { supply: 1000, privateKey: creatorKey });
    assert.equal(issued.status, 200, JSON.stringify(issued.body));
    const openPrice = Number(issued.body.spotPriceMicros);
    const bought = await postJson(second.rpcPort, `/nfts/${nftId}/shares/buy`, { coinMicros: 5_000_000, privateKey: creatorKey });
    assert.equal(bought.status, 200, JSON.stringify(bought.body));
    assert.ok(Number(bought.body.spotPriceMicros) > openPrice);
    assert.ok(Number(bought.body.sharesOut) > 0);

    await waitFor("shared trade", async () => {
      const chains = await Promise.all(nodes.map((node) => getJson(node.rpcPort, "/chain")));
      const markets = await Promise.all(nodes.map((node) => getJson(node.rpcPort, `/nfts/${nftId}/market`)));
      const height = Number(chains[0]?.height);
      const tip = chains[0]?.tip;
      return (
        height >= 3 &&
        chains.every((item) => item.height === height && item.tip === tip) &&
        markets.every((item) => item.spotPriceMicros === bought.body.spotPriceMicros && item.issued === true)
      );
    });
  } finally {
    await Promise.all(nodes.map((node) => node.stop()));
  }
});
