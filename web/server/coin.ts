import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decimalWidth } from '../shared/format.ts';
import { walletFromPrivateKey, type WalletAccount } from '../shared/crypto.ts';

export type LoadedCoin = {
  name: string;
  symbol: string;
  source: string;
  microsPerCoin: bigint;
  blockRewardMicros: bigint;
  faucetDripMicros: bigint;
  genesisMicros: bigint;
  virtualLiquidityMicros: bigint;
  faucetCooldownMs: number;
  faucet: WalletAccount;
};

type CoinFile = {
  name?: unknown;
  symbol?: unknown;
  microsPerCoin?: unknown;
  blockRewardCoins?: unknown;
  faucetDripCoins?: unknown;
  genesisCoins?: unknown;
  virtualLiquidityCoins?: unknown;
  faucetCooldownMs?: unknown;
  faucetPrivateKey?: unknown;
};

function asInt(value: unknown, label: string): bigint {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer in coin config`);
  }
  return BigInt(value);
}

function asText(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > 32) {
    throw new Error(`${label} must be a short string in coin config`);
  }
  return value.trim();
}

export function loadCoin(explicitPath?: string): LoadedCoin {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = explicitPath
    ? [explicitPath]
    : [
        path.resolve(here, '../../config/coin.json'),
        path.resolve(here, '../config/coin.json'),
      ];
  const source = candidates.find((candidate) => existsSync(candidate));
  if (!source) {
    throw new Error(`Coin config not found. Looked in ${candidates.join(', ')}`);
  }
  const raw = JSON.parse(readFileSync(source, 'utf8')) as CoinFile;
  const microsPerCoin = asInt(raw.microsPerCoin, 'microsPerCoin');
  decimalWidth(microsPerCoin);
  const coinsToMicros = (coins: bigint) => coins * microsPerCoin;
  if (typeof raw.faucetPrivateKey !== 'string') {
    throw new Error('faucetPrivateKey must be set in coin config');
  }
  const faucet = walletFromPrivateKey(raw.faucetPrivateKey);
  const cooldown = raw.faucetCooldownMs === undefined ? 60_000 : Number(raw.faucetCooldownMs);
  if (!Number.isSafeInteger(cooldown) || cooldown < 0) {
    throw new Error('faucetCooldownMs must be a non-negative integer');
  }
  return {
    name: asText(raw.name, 'name'),
    symbol: asText(raw.symbol, 'symbol'),
    source,
    microsPerCoin,
    blockRewardMicros: coinsToMicros(asInt(raw.blockRewardCoins, 'blockRewardCoins')),
    faucetDripMicros: coinsToMicros(asInt(raw.faucetDripCoins, 'faucetDripCoins')),
    genesisMicros: coinsToMicros(asInt(raw.genesisCoins, 'genesisCoins')),
    virtualLiquidityMicros: coinsToMicros(asInt(raw.virtualLiquidityCoins, 'virtualLiquidityCoins')),
    faucetCooldownMs: cooldown,
    faucet,
  };
}
