import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openMarket, quoteBuy, quoteSell, spotPrice } from '../server/amm.ts';
import { createApp } from '../server/app.ts';
import { loadCoin } from '../server/coin.ts';
import { HttpError } from '../server/errors.ts';
import { DemoNode } from '../server/node.ts';
import { createWallet, signTransfer } from '../shared/crypto.ts';

const coin = loadCoin();

function makeNode(port = 3001) {
  let now = 1_700_000_000_000;
  const node = new DemoNode({
    coin,
    port,
    peerPorts: [3001, 3002, 3003].filter((peer) => peer !== port),
    clock: () => now,
    maxDifficulty: 2,
  });
  return {
    node,
    advance(ms: number) {
      now += ms;
    },
  };
}

function assertHttp(error: unknown, status: number): void {
  assert.ok(error instanceof HttpError);
  assert.equal(error.status, status);
}

describe('coin config', () => {
  it('reads the name and symbol from coin config', () => {
    const file = JSON.parse(
      readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../config/coin.json'), 'utf8'),
    ) as { name: string; symbol: string };
    assert.equal(coin.name, file.name);
    assert.equal(coin.symbol, file.symbol);
    assert.equal(file.name, 'Coin');
    assert.equal(file.symbol, 'COIN');
    assert.match(coin.faucet.address, /^liam1[0-9a-f]{40}$/);
  });
});

describe('chain stub', () => {
  it('pays the faucet drip once per address per cooldown and rejects a replay', () => {
    const { node, advance } = makeNode();
    const wallet = createWallet();
    const first = node.faucet(wallet.address);
    assert.equal(first.balance, Number(coin.faucetDripMicros));
    assert.throws(() => node.faucet(wallet.address), (error) => {
      assertHttp(error, 429);
      return true;
    });
    advance(coin.faucetCooldownMs);
    const second = node.faucet(wallet.address);
    assert.equal(second.balance, Number(coin.faucetDripMicros) * 2);
  });

  it('rejects a bad signature and a double spend', () => {
    const { node } = makeNode();
    const wallet = createWallet();
    node.faucet(wallet.address);
    const body = {
      type: 'transfer' as const,
      from: wallet.address,
      to: coin.faucet.address,
      amount: 1_000_000,
      nonce: node.balance(wallet.address).nonce,
      timestamp: 1_700_000_000_000,
      publicKey: wallet.publicKey,
    };
    const tx = signTransfer(body, wallet.privateKey);
    assert.throws(() => node.submitTx({ ...tx, signature: 'ab'.repeat(64) }), (error) => {
      assertHttp(error, 400);
      return true;
    });
    node.submitTx(tx);
    assert.throws(() => node.submitTx(tx), (error) => {
      assertHttp(error, 400);
      return true;
    });
    const block = node.mine(wallet.address);
    assert.ok(block.hash.startsWith('0'.repeat(block.difficulty)));
    assert.equal(block.txs.some((item) => item.id === tx.id), true);
    assert.throws(() => node.submitTx(tx), (error) => {
      assertHttp(error, 400);
      return true;
    });
    const balance = node.balance(wallet.address).balance;
    assert.equal(balance, Number(coin.faucetDripMicros) - 1_000_000 + Number(coin.blockRewardMicros));
  });

  it('keeps node chains independent', () => {
    const { node: left } = makeNode(3001);
    const { node: right } = makeNode(3002);
    const wallet = createWallet();
    left.faucet(wallet.address);
    left.mine(wallet.address);
    assert.ok(left.health().height > right.health().height);
    assert.equal(right.balance(wallet.address).balance, 0);
  });
});

describe('share market', () => {
  it('keeps the pricing constant, raises spot on buy, and lowers it on sell', () => {
    const opened = openMarket(1_000n, 1_000_000_000n, 0);
    const k = opened.k;
    const before = spotPrice(opened);
    const bought = quoteBuy(opened, 10_000_000n);
    assert.equal(opened.k, k);
    const afterBuy = spotPrice({ coinReserve: bought.coinReserve, shareReserve: bought.shareReserve });
    assert.ok(afterBuy > before);
    assert.ok(bought.coinReserve * bought.shareReserve <= k);
    const sold = quoteSell(
      { ...opened, coinReserve: bought.coinReserve, shareReserve: bought.shareReserve },
      bought.sharesOut,
    );
    const afterSell = spotPrice(sold);
    assert.ok(afterSell < afterBuy);
    assert.throws(() => quoteBuy(opened, 10n ** 18n), (error) => {
      assertHttp(error, 400);
      return true;
    });
  });

  it('issues once, for the creator only, and conserves coins across a trade', () => {
    const { node } = makeNode();
    const creator = createWallet();
    const other = createWallet();
    node.faucet(creator.address);
    const nft = node.mintNft({ name: 'Owl', description: 'A test image', privateKey: creator.privateKey });
    assert.throws(() => node.issueShares(nft.id, { supply: 1000, privateKey: other.privateKey }), (error) => {
      assertHttp(error, 403);
      return true;
    });
    const issued = node.issueShares(nft.id, { supply: 1000, privateKey: creator.privateKey });
    assert.equal(issued.issued, true);
    assert.ok(issued.spotPriceMicros > 0);
    assert.throws(() => node.issueShares(nft.id, { supply: 1000, privateKey: creator.privateKey }), (error) => {
      assertHttp(error, 400);
      return true;
    });
    const before = node.balance(creator.address).balance;
    const bought = node.buyShares(nft.id, { coinMicros: 10_000_000, privateKey: creator.privateKey });
    assert.equal(before - node.balance(creator.address).balance, 10_000_000);
    assert.ok(bought.spotPriceMicros > issued.spotPriceMicros);
    assert.ok(bought.sharesOut > 0);
    assert.throws(() => node.sellShares(nft.id, { shares: 1, privateKey: other.privateKey }), (error) => {
      assertHttp(error, 400);
      return true;
    });
    const sold = node.sellShares(nft.id, { shares: bought.sharesOut, privateKey: creator.privateKey });
    assert.ok(sold.spotPriceMicros < bought.spotPriceMicros);
    assert.equal(sold.shareBalance, 0);
  });
});

describe('shops', () => {
  it('lists an NFT and moves it when another wallet buys', () => {
    const { node } = makeNode();
    const seller = createWallet();
    const buyer = createWallet();
    node.faucet(seller.address);
    node.faucet(buyer.address);
    const nft = node.mintNft({ name: 'Lamp', privateKey: seller.privateKey });
    const shop = node.createShop({ name: 'Shelf', description: 'Test shop', privateKey: seller.privateKey });
    const listed = node.listNft(shop.id, { nftId: nft.id, priceMicros: 2_000_000, privateKey: seller.privateKey });
    const listing = listed.listings[0];
    const sellerBefore = node.balance(seller.address).balance;
    const buyerBefore = node.balance(buyer.address).balance;
    const bought = node.buyListing(listing.id, { privateKey: buyer.privateKey });
    assert.equal(bought.nft.owner, buyer.address);
    assert.equal(bought.nft.listed, false);
    assert.equal(node.balance(seller.address).balance, sellerBefore + 2_000_000);
    assert.equal(node.balance(buyer.address).balance, buyerBefore - 2_000_000);
    assert.throws(() => node.buyListing(listing.id, { privateKey: seller.privateKey }), (error) => {
      assertHttp(error, 404);
      return true;
    });
  });
});

describe('http', () => {
  const { node } = makeNode();
  const app = createApp(node);
  const server = app.listen(0, '127.0.0.1');

  after(() => {
    server.close();
    node.stop();
  });

  it('serves health and a faucet error as JSON', async () => {
    await once(server, 'listening');
    const port = (server.address() as AddressInfo).port;
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    const healthBody = (await health.json()) as { ok: boolean };
    assert.equal(healthBody.ok, true);
    const bad = await fetch(`http://127.0.0.1:${port}/faucet`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: 'nope' }),
    });
    assert.equal(bad.status, 400);
    const body = (await bad.json()) as { error: string };
    assert.match(body.error, /address/i);
  });
});
