import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { coinsToMicros, isSafeInteger } from "./format.js";
import { importWallet } from "./wallet.js";

export interface CoinConfig {
  name: string;
  symbol: string;
  microsPerCoin: number;
  blockRewardMicros: number;
  genesisFaucetMicros: number;
  faucetDripMicros: number;
  faucetCooldownMs: number;
  faucetPrivateKey: string;
  faucetAddress: string;
  faucetPublicKey: string;
  sourcePath: string;
}

export const walletPackageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveInt(value: unknown, label: string): number {
  if (!isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer`);
  }
  return value;
}

function firstString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim().length > 0) return value;
  }
  return undefined;
}

function nonNegativeInt(value: unknown, label: string): number {
  if (!isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`);
  }
  return value;
}

export function resolveCoinConfigPath(explicit?: string): string {
  if (explicit) return path.resolve(explicit);
  if (process.env.COIN_CONFIG) return path.resolve(process.env.COIN_CONFIG);
  const repoConfig = path.resolve(walletPackageRoot, "../../config/coin.json");
  if (existsSync(repoConfig)) return repoConfig;
  const cwdConfig = path.resolve(process.cwd(), "config/coin.json");
  if (existsSync(cwdConfig)) return cwdConfig;
  const fallback = path.resolve(walletPackageRoot, "config/coin.json");
  if (existsSync(fallback)) return fallback;
  throw new Error("config/coin.json not found. Coin name and symbol come from that file.");
}

export function loadCoinConfig(explicit?: string): CoinConfig {
  const sourcePath = resolveCoinConfigPath(explicit);
  const parsed: unknown = JSON.parse(readFileSync(sourcePath, "utf8"));
  if (!isRecord(parsed)) {
    throw new Error("config/coin.json must be an object");
  }
  if (typeof parsed.name !== "string" || parsed.name.trim().length === 0 || parsed.name.length > 64) {
    throw new Error("config/coin.json name must be a non-empty string");
  }
  if (typeof parsed.symbol !== "string" || parsed.symbol.trim().length === 0 || parsed.symbol.length > 16) {
    throw new Error("config/coin.json symbol must be a non-empty string");
  }
  const faucetKey = firstString(parsed, ["faucetPrivateKey", "faucetKey"]);
  if (!faucetKey) {
    throw new Error("config/coin.json faucetPrivateKey is required (published test key)");
  }

  const microsPerCoin = positiveInt(parsed.microsPerCoin ?? parsed.micros ?? 1_000_000, "microsPerCoin");
  const blockRewardMicros =
    parsed.blockRewardMicros !== undefined
      ? nonNegativeInt(parsed.blockRewardMicros, "blockRewardMicros")
      : coinsToMicros(nonNegativeInt(parsed.blockRewardCoins ?? 50, "blockRewardCoins"), microsPerCoin);
  const genesisFaucetMicros =
    parsed.genesisFaucetMicros !== undefined
      ? positiveInt(parsed.genesisFaucetMicros, "genesisFaucetMicros")
      : coinsToMicros(positiveInt(parsed.genesisFaucetCoins ?? 1_000_000, "genesisFaucetCoins"), microsPerCoin);
  const faucetDripMicros =
    parsed.faucetDripMicros !== undefined
      ? positiveInt(parsed.faucetDripMicros, "faucetDripMicros")
      : coinsToMicros(positiveInt(parsed.faucetDripCoins ?? 100, "faucetDripCoins"), microsPerCoin);
  const faucetCooldownMs =
    parsed.faucetCooldownMs !== undefined
      ? positiveInt(parsed.faucetCooldownMs, "faucetCooldownMs")
      : positiveInt(parsed.faucetCooldownSeconds ?? 60, "faucetCooldownSeconds") * 1000;

  const wallet = importWallet(faucetKey);
  return {
    name: parsed.name.trim(),
    symbol: parsed.symbol.trim(),
    microsPerCoin,
    blockRewardMicros,
    genesisFaucetMicros,
    faucetDripMicros,
    faucetCooldownMs,
    faucetPrivateKey: wallet.privateKey,
    faucetAddress: wallet.address,
    faucetPublicKey: wallet.publicKey,
    sourcePath,
  };
}
