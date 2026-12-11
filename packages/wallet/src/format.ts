export function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

export function coinsToMicros(coins: number, microsPerCoin: number): number {
  if (!Number.isSafeInteger(coins) || coins < 0) {
    throw new Error("coin amount must be a non-negative integer");
  }
  if (!Number.isSafeInteger(microsPerCoin) || microsPerCoin <= 0) {
    throw new Error("microsPerCoin must be a positive integer");
  }
  const micros = coins * microsPerCoin;
  if (!Number.isSafeInteger(micros)) {
    throw new Error("coin amount overflows a safe integer");
  }
  return micros;
}

/** Integer division only. Trailing zeros in the fractional part are dropped. */
export function formatMicros(micros: number | bigint, microsPerCoin: number): string {
  if (!Number.isSafeInteger(microsPerCoin) || microsPerCoin <= 0) {
    throw new Error("microsPerCoin must be a positive integer");
  }
  const value = typeof micros === "bigint" ? micros : BigInt(micros);
  const scale = BigInt(microsPerCoin);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const whole = abs / scale;
  const frac = abs % scale;
  const width = microsPerCoin.toString().length - 1;
  const fracText = frac.toString().padStart(width, "0").replace(/0+$/, "");
  const body = fracText.length > 0 ? `${whole.toString()}.${fracText}` : whole.toString();
  return negative ? `-${body}` : body;
}

export function bigintToJsonNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error("balance exceeds a safe integer");
  }
  return Number(value);
}
