import { formatAmount, formatMicros, parseAmount } from '@shared/format';
import type { CoinInfo } from './api';

export function scaleOf(coin: CoinInfo): bigint {
  return BigInt(coin.microsPerCoin);
}

export function formatCoin(micros: number, coin: CoinInfo): string {
  return formatMicros(BigInt(micros), scaleOf(coin), coin.symbol);
}

export function formatCoinAmount(micros: number, coin: CoinInfo): string {
  return formatAmount(BigInt(micros), scaleOf(coin));
}

export function readCoinInput(input: string, coin: CoinInfo): number {
  const micros = parseAmount(input, scaleOf(coin));
  if (micros > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Amount is too large');
  return Number(micros);
}
