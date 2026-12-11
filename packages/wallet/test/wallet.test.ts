import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, test } from "node:test";
import { canonicalJson } from "../src/canonical.js";
import { loadCoinConfig } from "../src/coinConfig.js";
import { formatMicros } from "../src/format.js";
import { createLedger, LedgerError } from "../src/ledger.js";
import { signTx, txId, verifyTx } from "../src/tx.js";
import { createWallet, importWallet } from "../src/wallet.js";

const config = loadCoinConfig();

function flipSignature(signature: string): string {
  const last = signature.slice(-1);
  const replacement = last === "a" ? "b" : "a";
  return signature.slice(0, -1) + replacement;
}

describe("wallets and signatures", () => {
  test("signature roundtrip", () => {
    const created = createWallet();
    const imported = importWallet(created.privateKey);
    assert.equal(imported.address, created.address);
    assert.equal(imported.publicKey, created.publicKey);
    assert.match(created.address, /^liam1[0-9a-f]{40}$/);

    const tx = signTx(
      {
        from: created.address,
        to: createWallet().address,
        amount: 1_000_000,
        nonce: 0,
        timestamp: 1_700_000_000_000,
        publicKey: created.publicKey,
      },
      created.privateKey,
    );
    assert.equal(verifyTx(tx), true);
    assert.match(tx.signature, /^[0-9a-f]{128}$/);
    const { signature: ignored, ...unsigned } = tx;
    assert.equal(ignored.length, 128);
    assert.equal(txId(tx), txId(unsigned));
    assert.equal(txId(tx).length, 64);
  });

  test("bad signature rejected", () => {
    const wallet = createWallet();
    const other = createWallet();
    const tx = signTx(
      {
        from: wallet.address,
        to: other.address,
        amount: 5,
        nonce: 0,
        timestamp: 10,
        publicKey: wallet.publicKey,
      },
      wallet.privateKey,
    );
    const tampered = { ...tx, signature: flipSignature(tx.signature) };
    assert.equal(verifyTx(tampered), false);
    assert.equal(verifyTx({ ...tx, amount: tx.amount + 1 }), false);

    const wrongKey = signTx(
      {
        from: other.address,
        to: wallet.address,
        amount: 5,
        nonce: 0,
        timestamp: 10,
        publicKey: other.publicKey,
      },
      other.privateKey,
    );
    assert.equal(verifyTx({ ...tx, signature: wrongKey.signature }), false);

    const ledger = createLedger({ config, now: () => 0 });
    ledger.faucet(wallet.address);
    assert.throws(() => ledger.apply(tampered), (error: unknown) => {
      assert.ok(error instanceof LedgerError);
      assert.equal(error.message, "bad signature");
      return true;
    });
  });

  test("canonical JSON sorts keys and keeps integers", () => {
    assert.equal(canonicalJson({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
    assert.throws(() => canonicalJson(1.5), /safe integers/);
  });

  test("coin name and symbol come from config/coin.json", () => {
    assert.equal(config.name, "Coin");
    assert.equal(config.symbol, "COIN");
    assert.equal(config.microsPerCoin, 1_000_000);
    assert.equal(config.faucetDripMicros, 100_000_000);
    assert.equal(config.faucetCooldownMs, 60_000);
    const dir = mkdtempSync(path.join(tmpdir(), "minerva-coin-"));
    const file = path.join(dir, "coin.json");
    writeFileSync(
      file,
      JSON.stringify({
        name: "Pebble",
        symbol: "PBL",
        microsPerCoin: 1000,
        faucetDripCoins: 2,
        genesisFaucetCoins: 10,
        faucetCooldownSeconds: 60,
        faucetPrivateKey: config.faucetPrivateKey,
      }),
    );
    const loaded = loadCoinConfig(file);
    assert.equal(loaded.name, "Pebble");
    assert.equal(loaded.symbol, "PBL");
    assert.equal(loaded.faucetDripMicros, 2000);
  });
});

describe("ledger", () => {
  test("double-spend rejected", () => {
    let clock = 1_000;
    const ledger = createLedger({ config, now: () => clock });
    const alice = createWallet();
    const bob = createWallet();
    ledger.faucet(alice.address);
    const amount = config.faucetDripMicros;
    const first = signTx(
      {
        from: alice.address,
        to: bob.address,
        amount,
        nonce: 0,
        timestamp: 2_000,
        publicKey: alice.publicKey,
      },
      alice.privateKey,
    );
    ledger.apply(first);
    assert.throws(() => ledger.apply(first), (error: unknown) => {
      assert.ok(error instanceof LedgerError);
      assert.equal(error.message, "double spend");
      return true;
    });
    const replay = signTx(
      {
        from: alice.address,
        to: bob.address,
        amount: 1,
        nonce: 0,
        timestamp: 3_000,
        publicKey: alice.publicKey,
      },
      alice.privateKey,
    );
    assert.throws(() => ledger.apply(replay), (error: unknown) => {
      assert.ok(error instanceof LedgerError);
      assert.equal(error.message, "double spend");
      return true;
    });
    assert.equal(ledger.getBalanceMicros(alice.address), 0n);
    assert.equal(ledger.getBalanceMicros(bob.address), BigInt(amount));
  });

  test("faucet cooldown", () => {
    let clock = 10_000;
    const ledger = createLedger({ config, now: () => clock });
    const alice = createWallet();
    const bob = createWallet();
    ledger.faucet(alice.address);
    assert.throws(() => ledger.faucet(alice.address), (error: unknown) => {
      assert.ok(error instanceof LedgerError);
      assert.equal(error.status, 429);
      assert.equal(error.message, "faucet cooldown");
      assert.equal(error.details.retryAfterMs, 60_000);
      return true;
    });
    clock += 59_999;
    assert.throws(() => ledger.faucet(alice.address), /faucet cooldown/);
    ledger.faucet(bob.address);
    clock += 1;
    ledger.faucet(alice.address);
    assert.equal(ledger.getBalanceMicros(alice.address), BigInt(config.faucetDripMicros) * 2n);
    assert.equal(ledger.getBalanceMicros(bob.address), BigInt(config.faucetDripMicros));
  });

  test("balances update", () => {
    const ledger = createLedger({ config, now: () => 50 });
    const alice = createWallet();
    const bob = createWallet();
    assert.equal(ledger.getBalanceMicros(alice.address), 0n);
    const drip = ledger.faucet(alice.address);
    assert.equal(drip.amount, config.faucetDripMicros);
    assert.equal(verifyTx(drip), true);
    assert.equal(ledger.getBalanceMicros(alice.address), BigInt(config.faucetDripMicros));
    assert.equal(ledger.getBalanceMicros(config.faucetAddress), BigInt(config.genesisFaucetMicros - config.faucetDripMicros));

    const sendMicros = 1_000_000;
    ledger.apply(
      signTx(
        {
          from: alice.address,
          to: bob.address,
          amount: sendMicros,
          nonce: ledger.getNonce(alice.address),
          timestamp: 60,
          publicKey: alice.publicKey,
        },
        alice.privateKey,
      ),
    );
    assert.equal(ledger.getBalanceMicros(alice.address), BigInt(config.faucetDripMicros - sendMicros));
    assert.equal(ledger.getBalanceMicros(bob.address), BigInt(sendMicros));
    assert.equal(ledger.totalSupplyMicros(), BigInt(config.genesisFaucetMicros));
    assert.equal(formatMicros(ledger.getBalanceMicros(bob.address), config.microsPerCoin), "1");
    assert.equal(formatMicros(config.faucetDripMicros, config.microsPerCoin), "100");
  });
});
