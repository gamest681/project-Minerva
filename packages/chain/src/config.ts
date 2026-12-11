import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normalizePrivKey } from "./crypto.js";

export type CoinConfig = {
  name: string;
  symbol: string;
  microsPerCoin: number;
  blockRewardCoins: number;
  faucetCoins: number;
  faucetDripCoins: number;
  virtualReserveCoins: number;
  faucetCooldownMs: number;
  faucetPrivateKey: string;
  note: string;
  file?: string;
};

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function parseCoinConfig(raw: unknown, file?: string): CoinConfig {
  if (!raw || typeof raw !== "object") throw new Error("coin config must be an object");
  const record = raw as Record<string, unknown>;
  if (typeof record.name !== "string" || record.name.trim() === "") {
    throw new Error("coin config is missing name");
  }
  if (typeof record.symbol !== "string" || record.symbol.trim() === "") {
    throw new Error("coin config is missing symbol");
  }
  if (!isPositiveInt(record.microsPerCoin)) throw new Error("microsPerCoin must be a positive integer");
  if (!isPositiveInt(record.blockRewardCoins)) throw new Error("blockRewardCoins must be a positive integer");
  if (!isPositiveInt(record.faucetCoins)) throw new Error("faucetCoins must be a positive integer");
  if (typeof record.faucetPrivateKey !== "string") throw new Error("faucetPrivateKey is required");
  if (typeof record.note !== "string" || record.note.trim().length < 20) {
    throw new Error("coin config note must say this key is for the test network");
  }
  const faucetDripCoins = record.faucetDripCoins === undefined ? 100 : record.faucetDripCoins;
  const virtualReserveCoins = record.virtualReserveCoins === undefined ? 1_000 : record.virtualReserveCoins;
  if (!isPositiveInt(faucetDripCoins)) throw new Error("faucetDripCoins must be a positive integer");
  if (!isPositiveInt(virtualReserveCoins)) throw new Error("virtualReserveCoins must be a positive integer");
  let faucetCooldownMs = 60_000;
  if (record.faucetCooldownMs !== undefined) {
    if (!isNonNegativeInt(record.faucetCooldownMs)) throw new Error("faucetCooldownMs must be a non-negative integer");
    faucetCooldownMs = record.faucetCooldownMs;
  } else if (record.faucetCooldownSeconds !== undefined) {
    if (!isNonNegativeInt(record.faucetCooldownSeconds)) {
      throw new Error("faucetCooldownSeconds must be a non-negative integer");
    }
    faucetCooldownMs = record.faucetCooldownSeconds * 1000;
    if (!Number.isSafeInteger(faucetCooldownMs)) throw new Error("coin amounts overflow");
  }
  const faucetPrivateKey = normalizePrivKey(record.faucetPrivateKey);
  const grant = record.faucetCoins * record.microsPerCoin;
  const reward = record.blockRewardCoins * record.microsPerCoin;
  const drip = faucetDripCoins * record.microsPerCoin;
  const virtual = virtualReserveCoins * record.microsPerCoin;
  if (!Number.isSafeInteger(grant) || !Number.isSafeInteger(reward) || !Number.isSafeInteger(drip) || !Number.isSafeInteger(virtual)) {
    throw new Error("coin amounts overflow");
  }
  return {
    name: record.name.trim(),
    symbol: record.symbol.trim(),
    microsPerCoin: record.microsPerCoin,
    blockRewardCoins: record.blockRewardCoins,
    faucetCoins: record.faucetCoins,
    faucetDripCoins,
    virtualReserveCoins,
    faucetCooldownMs,
    faucetPrivateKey,
    note: record.note.trim(),
    file,
  };
}

export function publicCoin(config: CoinConfig): { name: string; symbol: string; microsPerCoin: number } {
  return {
    name: config.name,
    symbol: config.symbol,
    microsPerCoin: config.microsPerCoin,
  };
}

export function blockRewardMicros(config: CoinConfig): number {
  return config.blockRewardCoins * config.microsPerCoin;
}

export function faucetGrantMicros(config: CoinConfig): number {
  return config.faucetCoins * config.microsPerCoin;
}

export function faucetDripMicros(config: CoinConfig): number {
  return config.faucetDripCoins * config.microsPerCoin;
}

export function virtualReserveMicros(config: CoinConfig): number {
  return config.virtualReserveCoins * config.microsPerCoin;
}

function findConfigFile(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    process.env.COIN_CONFIG,
    path.resolve(process.cwd(), "config/coin.json"),
    path.resolve(process.cwd(), "../../config/coin.json"),
    path.resolve(here, "../../config/coin.json"),
    path.resolve(here, "../../../config/coin.json"),
  ].filter((item): item is string => Boolean(item));
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("config/coin.json not found");
}

export function loadCoinConfig(explicit?: string): CoinConfig {
  const file = explicit ?? findConfigFile();
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  return parseCoinConfig(raw, file);
}
