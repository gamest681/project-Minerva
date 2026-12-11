import { defaultCoinConfig, loadCoinConfig, overlayCoinConfig, validateCoinConfig } from "./config.js";
import { SharesError } from "./errors.js";
import type { CoinConfig, SharesState } from "./types.js";

export interface CreateStateOptions {
  /** Overlay on defaults. Omit to read config/coin.json (placeholder Coin / COIN when absent). */
  config?: Partial<CoinConfig>;
  coinBalances?: Record<string, bigint>;
  /** Set true to read the coin file even when `config` is also passed. */
  fromFile?: boolean;
}

export function createState(options?: CreateStateOptions): SharesState {
  const fromFile = options?.fromFile ?? options?.config === undefined;
  const base = fromFile ? loadCoinConfig() : defaultCoinConfig();
  const config = validateCoinConfig(overlayCoinConfig(base, options?.config));
  const coinBalances: Record<string, bigint> = {};
  for (const [address, amount] of Object.entries(options?.coinBalances ?? {})) {
    if (address.length === 0) {
      throw new SharesError("invalid_action", "address is required");
    }
    if (typeof amount !== "bigint" || amount < 0n) {
      throw new SharesError("invalid_amount", "coin balance must be a non-negative integer");
    }
    coinBalances[address] = amount;
  }
  return {
    config,
    nfts: {},
    markets: {},
    trades: [],
    coinBalances,
    shareBalances: {},
    nextNftNonce: 1,
  };
}
