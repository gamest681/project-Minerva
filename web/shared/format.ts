const SCALE_WIDTH = new Map<string, number>();

export function decimalWidth(scale: bigint): number {
  const key = scale.toString();
  const cached = SCALE_WIDTH.get(key);
  if (cached !== undefined) return cached;
  if (scale < 1n) throw new Error('Coin scale must be a positive power of 10');
  let width = 0;
  let n = scale;
  while (n > 1n) {
    if (n % 10n !== 0n) throw new Error('Coin scale must be a power of 10');
    n /= 10n;
    width += 1;
  }
  SCALE_WIDTH.set(key, width);
  return width;
}

function withCommas(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Format an integer micros amount using the coin scale. No binary floating point. */
export function formatAmount(amount: bigint, scale: bigint): string {
  const neg = amount < 0n;
  const value = neg ? -amount : amount;
  const whole = value / scale;
  const frac = value % scale;
  const width = decimalWidth(scale);
  const fracText = frac.toString().padStart(width, '0').replace(/0+$/, '');
  const body = fracText ? `${withCommas(whole.toString())}.${fracText}` : withCommas(whole.toString());
  return neg ? `-${body}` : body;
}

export function formatMicros(amount: bigint, scale: bigint, symbol: string): string {
  return `${formatAmount(amount, scale)} ${symbol}`;
}

/** Parse a decimal coin string into micros. Rejects more fractional digits than the scale. */
export function parseAmount(input: string, scale: bigint): bigint {
  const text = input.trim();
  const width = decimalWidth(scale);
  const match = new RegExp(`^(\\d+)(?:\\.(\\d{0,${width}}))?$`).exec(text);
  if (!match) {
    throw new Error(`Enter a coin amount with up to ${width} decimal places`);
  }
  const whole = BigInt(match[1]);
  const frac = (match[2] ?? '').padEnd(width, '0');
  return whole * scale + (frac ? BigInt(frac) : 0n);
}

export function shortId(value: string, head = 8, tail = 4): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function formatWhen(timestamp: number, now = Date.now()): string {
  if (!timestamp) return 'genesis';
  const delta = Math.max(0, now - timestamp);
  if (delta < 5_000) return 'just now';
  if (delta < 60_000) return `${Math.floor(delta / 1000)}s ago`;
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
  return new Date(timestamp).toLocaleString();
}
