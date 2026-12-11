import { SharesError } from "./errors.js";
import type { BuyFill, Reserve, SellFill, SharesState } from "./types.js";

/**
 * Spot price in coin micros per share: coinReserve / shareReserve.
 * Accepts reserves, or a state and an NFT id.
 */
export function spotPrice(coinReserve: bigint, shareReserve: bigint): bigint;
export function spotPrice(state: SharesState, nftId: string): bigint;
export function spotPrice(
  coinReserveOrState: bigint | SharesState,
  shareReserveOrNftId: bigint | string,
): bigint {
  if (typeof coinReserveOrState === "bigint") {
    if (typeof shareReserveOrNftId !== "bigint") {
      throw new SharesError("invalid_amount", "share reserve must be an integer");
    }
    if (shareReserveOrNftId <= 0n) {
      throw new SharesError("empty_reserve", "share reserve must be positive");
    }
    if (coinReserveOrState < 0n) {
      throw new SharesError("invalid_amount", "coin reserve must be non-negative");
    }
    return coinReserveOrState / shareReserveOrNftId;
  }
  if (typeof shareReserveOrNftId !== "string" || shareReserveOrNftId.length === 0) {
    throw new SharesError("unknown_nft", "nft id is required");
  }
  const market = coinReserveOrState.markets[shareReserveOrNftId];
  if (!market) {
    throw new SharesError("not_issued", "shares have not been issued");
  }
  return spotPrice(market.coinReserve, market.shareReserve);
}

/**
 * Buy with `dC` coin micros.
 * newCoin = coinReserve + dC, newShare = k / newCoin (integer division).
 * If the product would fall below k, one extra share stays in the reserve.
 */
export function quoteBuy(pool: Reserve, coinMicros: bigint): BuyFill {
  if (typeof coinMicros !== "bigint" || coinMicros <= 0n) {
    throw new SharesError("invalid_amount", "coin amount must be a positive integer");
  }
  assertPool(pool);
  const newCoin = pool.coinReserve + coinMicros;
  let newShare = pool.k / newCoin;
  if (newShare <= 0n) {
    throw new SharesError("overbuy", "cannot overbuy the share reserve");
  }
  if (newCoin * newShare < pool.k) {
    newShare += 1n;
  }
  if (newShare >= pool.shareReserve) {
    throw new SharesError("no_shares_out", "buy outputs no shares");
  }
  const sharesOut = pool.shareReserve - newShare;
  const k = newCoin * newShare;
  if (sharesOut <= 0n || k < pool.k) {
    throw new SharesError("invariant", "k decreased");
  }
  return { coinReserve: newCoin, shareReserve: newShare, k, sharesOut, coinMicros };
}

/**
 * Sell `dS` shares.
 * newShare = shareReserve + dS, newCoin = k / newShare (integer division).
 * If the product would fall below k, one extra micro stays in the coin reserve.
 */
export function quoteSell(pool: Reserve, shares: bigint): SellFill {
  if (typeof shares !== "bigint" || shares <= 0n) {
    throw new SharesError("invalid_amount", "share amount must be a positive integer");
  }
  assertPool(pool);
  const newShare = pool.shareReserve + shares;
  let newCoin = pool.k / newShare;
  if (newShare * newCoin < pool.k) {
    newCoin += 1n;
  }
  if (newCoin <= 0n || newCoin >= pool.coinReserve) {
    throw new SharesError("no_coins_out", "sell outputs no coins");
  }
  const coinMicros = pool.coinReserve - newCoin;
  const k = newCoin * newShare;
  if (coinMicros <= 0n || k < pool.k) {
    throw new SharesError("invariant", "k decreased");
  }
  return { coinReserve: newCoin, shareReserve: newShare, k, shares, coinMicros };
}

function assertPool(pool: Reserve): void {
  if (
    typeof pool.coinReserve !== "bigint" ||
    typeof pool.shareReserve !== "bigint" ||
    typeof pool.k !== "bigint" ||
    pool.coinReserve <= 0n ||
    pool.shareReserve <= 0n ||
    pool.k <= 0n
  ) {
    throw new SharesError("empty_reserve", "share market has no reserve");
  }
}
