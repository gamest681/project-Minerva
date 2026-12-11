import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadCoinConfig, walletPackageRoot } from "../src/coinConfig.js";
import { DEMO_MESSAGE, DEFAULT_PORT } from "../src/demo.js";
import { createLedger } from "../src/ledger.js";
import { startServer } from "../src/server.js";
import { signTx } from "../src/tx.js";
import { createWallet } from "../src/wallet.js";

const config = loadCoinConfig();
let clock = 1_000_000;
const ledger = createLedger({ config, now: () => clock });

let base = "";
let closeServer: (() => Promise<void>) | undefined;

before(async () => {
  const started = await startServer({ ledger, port: 0 });
  base = started.url;
  closeServer = () =>
    new Promise((resolve, reject) => {
      started.server.close((error) => (error ? reject(error) : resolve()));
    });
});

after(async () => {
  await closeServer?.();
});

async function api(pathname: string, init?: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${base}${pathname}`, init);
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}

describe("node API", { concurrency: 1 }, () => {
  test("health, explorer page, and coin config", async () => {
    assert.equal(DEFAULT_PORT, 3010);
    const health = await api("/health");
    assert.equal(health.status, 200);
    assert.equal(health.body.message, DEMO_MESSAGE);
    const coin = health.body.coin as { name: string; symbol: string };
    assert.equal(coin.name, config.name);
    assert.equal(coin.symbol, config.symbol);
    assert.equal(health.body.faucetAddress, config.faucetAddress);

    const page = await fetch(`${base}/`);
    const html = await page.text();
    assert.equal(page.headers.get("content-type"), "text/html; charset=utf-8");
    assert.match(html, /Minerva test network demo/);
    assert.match(html, /Test coins only/);
    assert.match(html, /Not real money/);
    assert.doesNotMatch(html, /invest|profit|yield|APY|dividend/i);

    const file = readFileSync(path.join(walletPackageRoot, "src/explorer.html"), "utf8");
    assert.equal(html, file);
    const here = path.dirname(fileURLToPath(import.meta.url));
    assert.ok(here.includes(`${path.sep}test`));
  });

  test("faucet cooldown and balances update", async () => {
    const alice = createWallet();
    const first = await api("/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: alice.address }),
    });
    assert.equal(first.status, 200);
    assert.equal(first.body.amount, config.faucetDripMicros);

    const again = await api("/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: alice.address }),
    });
    assert.equal(again.status, 429);
    assert.equal(again.body.error, "faucet cooldown");

    const account = await api(`/address/${alice.address}`);
    assert.equal(account.status, 200);
    assert.equal(account.body.balanceMicros, config.faucetDripMicros);
    assert.equal(account.body.nonce, 0);

    const listed = await api("/txs?limit=5");
    const txs = listed.body.txs as Array<{ id: string }>;
    assert.ok(txs.some((tx) => tx.id === first.body.id));
    const one = await api(`/tx/${String(first.body.id)}`);
    assert.equal(one.status, 200);
    assert.equal(one.body.id, first.body.id);
  });

  test("bad signature rejected and double-spend rejected", async () => {
    const alice = createWallet();
    const bob = createWallet();
    clock += 60_000;
    const drip = await api("/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: alice.address }),
    });
    assert.equal(drip.status, 200);

    const account = await api(`/address/${alice.address}`);
    const nonce = account.body.nonce as number;
    const amount = account.body.balanceMicros as number;
    const signed = signTx(
      {
        from: alice.address,
        to: bob.address,
        amount,
        nonce,
        timestamp: clock + 5,
        publicKey: alice.publicKey,
      },
      alice.privateKey,
    );
    const bad = await api("/tx", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...signed, signature: `${signed.signature.slice(0, -1)}a` === signed.signature ? signed.signature.slice(0, -1) + "b" : signed.signature.slice(0, -1) + "a" }),
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "bad signature");

    const ok = await api("/tx", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(signed),
    });
    assert.equal(ok.status, 200);
    const replay = await api("/tx", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(signed),
    });
    assert.equal(replay.status, 409);
    assert.equal(replay.body.error, "double spend");

    const sender = await api(`/address/${alice.address}`);
    const recipient = await api(`/address/${bob.address}`);
    assert.equal(sender.body.balanceMicros, 0);
    assert.equal(recipient.body.balanceMicros, amount);
  });
});
