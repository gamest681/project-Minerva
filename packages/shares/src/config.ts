import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { SharesError } from "./errors.js";
import type { CoinConfig } from "./types.js";

/** One coin = 1_000_000 micros. Opening reserve = 1_000 coins. */
export const MICROS_PER_COIN = 1_000_000n;
export const DEFAULT_VIRTUAL_COINS = 1_000n;

export function defaultCoinConfig(): CoinConfig {
  return {
    name: "Coin",
    symbol: "COIN",
    microsPerCoin: MICROS_PER_COIN,
    virtualReserveMicros: DEFAULT_VIRTUAL_COINS * MICROS_PER_COIN,
  };
}

export function coinConfigFromJson(raw: unknown): CoinConfig {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SharesError("invalid_config", "coin config must be a JSON object");
  }
  const obj = raw as Record<string, unknown>;
  const defaults = defaultCoinConfig();
  const name = pickString(obj, ["name", "coinName"]) ?? defaults.name;
  const symbol = pickString(obj, ["symbol", "coinSymbol"]) ?? defaults.symbol;
  const microsPerCoin = pickOptionalUint(obj, ["microsPerCoin"]) ?? defaults.microsPerCoin;
  const virtualMicros = pickOptionalUint(obj, ["virtualReserveMicros", "virtualLiquidityMicros"]);
  const virtualCoins = pickOptionalUint(obj, ["virtualReserveCoins", "virtualLiquidityCoins"]);
  const virtualReserveMicros =
    virtualMicros ??
    (virtualCoins !== undefined ? virtualCoins * microsPerCoin : defaults.virtualReserveMicros);
  return validateCoinConfig({ name, symbol, microsPerCoin, virtualReserveMicros });
}

export function loadCoinConfig(filePath?: string): CoinConfig {
  const resolved = filePath ?? findCoinConfigPath();
  if (!resolved || !existsSync(resolved)) {
    return defaultCoinConfig();
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(resolved, "utf8")) as unknown;
  } catch {
    throw new SharesError("invalid_config", "coin config is not valid JSON");
  }
  return coinConfigFromJson(raw);
}

export function validateCoinConfig(config: CoinConfig): CoinConfig {
  if (typeof config.name !== "string" || config.name.trim().length === 0) {
    throw new SharesError("invalid_config", "coin name is required");
  }
  if (typeof config.symbol !== "string" || config.symbol.trim().length === 0) {
    throw new SharesError("invalid_config", "coin symbol is required");
  }
  if (typeof config.microsPerCoin !== "bigint" || config.microsPerCoin <= 0n) {
    throw new SharesError("invalid_config", "microsPerCoin must be a positive integer");
  }
  if (typeof config.virtualReserveMicros !== "bigint" || config.virtualReserveMicros <= 0n) {
    throw new SharesError("invalid_config", "virtual coin reserve must be a positive integer");
  }
  return {
    name: config.name,
    symbol: config.symbol,
    microsPerCoin: config.microsPerCoin,
    virtualReserveMicros: config.virtualReserveMicros,
  };
}

export function overlayCoinConfig(base: CoinConfig, partial?: Partial<CoinConfig>): CoinConfig {
  const next: CoinConfig = { ...base };
  if (!partial) return next;
  if (partial.name !== undefined) next.name = partial.name;
  if (partial.symbol !== undefined) next.symbol = partial.symbol;
  if (partial.microsPerCoin !== undefined) next.microsPerCoin = partial.microsPerCoin;
  if (partial.virtualReserveMicros !== undefined) {
    next.virtualReserveMicros = partial.virtualReserveMicros;
  }
  return next;
}

function findCoinConfigPath(): string | undefined {
  const fromEnv = process.env.MINERVA_COIN_CONFIG;
  if (fromEnv !== undefined && fromEnv.length > 0) {
    if (!existsSync(fromEnv)) {
      throw new SharesError("invalid_config", "MINERVA_COIN_CONFIG does not exist");
    }
    return fromEnv;
  }
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    resolve(process.cwd(), "config/coin.json"),
    resolve(process.cwd(), "../../config/coin.json"),
    resolve(here, "../../../config/coin.json"),
  ];
  return candidates.find((candidate) => existsSync(candidate));
}

function pickString(obj: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    const value = obj[key];
    if (typeof value !== "string" || value.trim().length === 0) {
      throw new SharesError("invalid_config", `${key} must be a non-empty string`);
    }
    return value;
  }
  return undefined;
}

function pickOptionalUint(obj: Record<string, unknown>, keys: readonly string[]): bigint | undefined {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
    return parseUint(obj[key], key);
  }
  return undefined;
}

function parseUint(value: unknown, label: string): bigint {
  if (typeof value === "bigint") {
    if (value < 0n) {
      throw new SharesError("invalid_config", `${label} must be a non-negative integer`);
    }
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new SharesError("invalid_config", `${label} must be a non-negative integer`);
    }
    return BigInt(value);
  }
  if (typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value)) {
    return BigInt(value);
  }
  throw new SharesError("invalid_config", `${label} must be a non-negative integer`);
}
