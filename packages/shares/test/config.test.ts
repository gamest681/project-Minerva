import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  coinConfigFromJson,
  defaultCoinConfig,
  loadCoinConfig,
  SharesError,
} from "../src/index.js";

test("placeholder coin config is Coin / COIN", () => {
  const config = defaultCoinConfig();
  assert.equal(config.name, "Coin");
  assert.equal(config.symbol, "COIN");
  assert.equal(config.microsPerCoin, 1_000_000n);
  assert.equal(config.virtualReserveMicros, 1_000_000_000n);
  const missing = loadCoinConfig(join(tmpdir(), "minerva-missing-coin.json"));
  assert.equal(missing.name, "Coin");
  assert.equal(missing.symbol, "COIN");
  assert.equal(missing.virtualReserveMicros, 1_000_000_000n);
});

test("coin config file supplies name, symbol, and virtual reserve", () => {
  const dir = mkdtempSync(join(tmpdir(), "minerva-coin-"));
  const file = join(dir, "coin.json");
  try {
    writeFileSync(
      file,
      JSON.stringify({
        name: "Pebble",
        symbol: "PBL",
        microsPerCoin: 1_000_000,
        virtualReserveCoins: 2,
        faucetPrivateKey: "test-only-not-used",
      }),
    );
    const config = loadCoinConfig(file);
    assert.equal(config.name, "Pebble");
    assert.equal(config.symbol, "PBL");
    assert.equal(config.microsPerCoin, 1_000_000n);
    assert.equal(config.virtualReserveMicros, 2_000_000n);
    assert.equal("faucetPrivateKey" in config, false);
    assert.deepEqual(Object.keys(config).sort(), [
      "microsPerCoin",
      "name",
      "symbol",
      "virtualReserveMicros",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("explicit virtual micros win over a coin count", () => {
  const config = coinConfigFromJson({
    name: "Coin",
    symbol: "COIN",
    virtualReserveMicros: "5000000",
    virtualReserveCoins: 9,
  });
  assert.equal(config.virtualReserveMicros, 5_000_000n);
});

test("a fractional coin amount in config fails", () => {
  assert.throws(
    () => coinConfigFromJson({ microsPerCoin: 1.5 }),
    (err: unknown) => {
      assert.ok(err instanceof SharesError);
      assert.equal(err.code, "invalid_config");
      return true;
    },
  );
});
