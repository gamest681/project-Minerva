import { HttpError } from './errors.ts';

export type Market = {
  k: bigint;
  coinReserve: bigint;
  shareReserve: bigint;
  openingPriceMicros: bigint;
  openedAt: number;
};

export function spotPrice(market: { coinReserve: bigint; shareReserve: bigint }): bigint {
  if (market.shareReserve <= 0n) return 0n;
  return market.coinReserve / market.shareReserve;
}

export function openMarket(supply: bigint, virtualCoins: bigint, openedAt: number): Market {
  if (supply <= 0n) throw new HttpError(400, 'Share supply must be positive');
  if (virtualCoins <= 0n) throw new HttpError(400, 'Virtual coin reserve must be positive');
  const k = virtualCoins * supply;
  return {
    k,
    coinReserve: virtualCoins,
    shareReserve: supply,
    openingPriceMicros: spotPrice({ coinReserve: virtualCoins, shareReserve: supply }),
    openedAt,
  };
}

export function quoteBuy(market: Market, coinMicros: bigint): { coinReserve: bigint; shareReserve: bigint; sharesOut: bigint } {
  if (coinMicros <= 0n) throw new HttpError(400, 'Buy amount must be positive');
  const coinReserve = market.coinReserve + coinMicros;
  const shareReserve = market.k / coinReserve;
  if (shareReserve <= 0n) throw new HttpError(400, 'That buy would take the whole share reserve');
  const sharesOut = market.shareReserve - shareReserve;
  if (sharesOut <= 0n) throw new HttpError(400, 'That buy is too small to receive a share');
  return { coinReserve, shareReserve, sharesOut };
}

export function quoteSell(market: Market, shares: bigint): { coinReserve: bigint; shareReserve: bigint; coinsOut: bigint } {
  if (shares <= 0n) throw new HttpError(400, 'Share amount must be positive');
  const shareReserve = market.shareReserve + shares;
  const coinReserve = market.k / shareReserve;
  const coinsOut = market.coinReserve - coinReserve;
  if (coinsOut <= 0n) throw new HttpError(400, 'That sale would pay no test coins');
  return { coinReserve, shareReserve, coinsOut };
}
