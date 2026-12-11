export type Trade = {
  nftId?: string;
  side: 'buy' | 'sell';
  address: string;
  coinMicros: number;
  shares: number;
  priceMicros: number;
  timestamp: number;
};

export type Nft = {
  id: string;
  creator: string;
  owner: string;
  name: string;
  description: string;
  imageUrl: string;
  shareSupply: number;
};

export type Market = {
  issued: boolean;
  coinReserve: number;
  shareReserve: number;
  spotPriceMicros: number;
  openingPriceMicros: number;
  openedAt: number | null;
  trades: Trade[];
  shareBalance: number;
};

export const SHARE_SUPPLY = 1_000_000;
export const QUICK_PRESETS = [10, 50, 100, 500] as const;
export type QuickPreset = (typeof QUICK_PRESETS)[number];
export type LaneId = 'fresh' | 'stretch' | 'graduated';
export type CandleFrame = '1m' | '5m' | '15m' | 'all';

export type Candle = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
};

export type HolderRow = {
  address: string;
  shares: number;
  pct: number;
};

const TICKER = /^\$([A-Z0-9]{2,8})\b/;

export function curveProgress(shareSupply: number, shareReserve: number, issued: boolean): number {
  if (!issued || shareSupply <= 0) return 0;
  const sold = Math.max(0, shareSupply - shareReserve);
  const pct = Math.floor((sold / shareSupply / 0.4) * 100);
  return Math.max(0, Math.min(100, pct));
}

export function laneOf(progress: number, issued: boolean): LaneId {
  if (!issued || progress < 55) return 'fresh';
  if (progress >= 100) return 'graduated';
  return 'stretch';
}

export function tickerOf(name: string, description: string): string {
  const match = TICKER.exec(description.trim());
  if (match?.[1]) return match[1];
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return letters.slice(0, 6) || 'NFT';
}

export function blurbOf(description: string): string {
  return description.replace(/^\$[A-Z0-9]{2,8}\b\s*/, '').trim();
}

export function ageLabel(timestamp: number | null, now = Date.now()): string {
  if (!timestamp) return 'new';
  const delta = Math.max(0, now - timestamp);
  if (delta < 60_000) return `${Math.max(1, Math.floor(delta / 1000))}s`;
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h`;
  return `${Math.floor(delta / 86_400_000)}d`;
}

export function marketCapMicros(spotMicros: number, shareSupply: number): number {
  const cap = BigInt(Math.max(0, spotMicros)) * BigInt(Math.max(0, shareSupply));
  return cap > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(cap);
}

export function volumeMicros(trades: Trade[]): number {
  return trades.reduce((sum, trade) => sum + trade.coinMicros, 0);
}

export function formatChange(spot: number, open: number): { text: string; up: boolean } {
  if (open <= 0 || spot <= 0) return { text: '0.0%', up: true };
  const pct = ((spot - open) / open) * 100;
  const up = pct >= 0;
  const abs = Math.abs(pct);
  const digits = abs >= 100 ? 0 : 1;
  return { text: `${up ? '+' : '−'}${abs.toFixed(digits)}%`, up };
}

export function compactMicros(micros: number, scale: number): string {
  if (!Number.isFinite(micros) || !Number.isFinite(scale) || scale <= 0) return '0';
  const neg = micros < 0;
  const whole = Math.abs(micros) / scale;
  let body: string;
  if (whole >= 1_000_000) body = `${trimNum(whole / 1_000_000)}M`;
  else if (whole >= 1_000) body = `${trimNum(whole / 1_000)}K`;
  else if (whole >= 1) body = trimNum(whole);
  else if (whole >= 0.01) body = whole.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  else if (whole === 0) body = '0';
  else body = whole.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  return neg ? `-${body}` : body;
}

function trimNum(value: number): string {
  const fixed = value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);
  return fixed.replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
}

export function holdersOf(trades: Trade[], shareSupply: number): HolderRow[] {
  const map = new Map<string, number>();
  for (const trade of trades) {
    const current = map.get(trade.address) ?? 0;
    map.set(trade.address, trade.side === 'buy' ? current + trade.shares : current - trade.shares);
  }
  const rows: HolderRow[] = [];
  for (const [address, shares] of map) {
    if (shares <= 0) continue;
    rows.push({
      address,
      shares,
      pct: shareSupply > 0 ? (shares / shareSupply) * 100 : 0,
    });
  }
  rows.sort((a, b) => b.shares - a.shares);
  return rows;
}

export function costBasis(trades: Trade[], address: string, spot: number, held: number): {
  avg: number;
  value: number;
  pnl: number;
  pnlPct: number;
} {
  let shares = 0n;
  let cost = 0n;
  for (const trade of trades) {
    if (trade.address !== address) continue;
    if (trade.side === 'buy') {
      shares += BigInt(trade.shares);
      cost += BigInt(trade.coinMicros);
    } else if (shares > 0n) {
      const sold = BigInt(trade.shares) > shares ? shares : BigInt(trade.shares);
      cost -= (cost * sold) / shares;
      shares -= sold;
    }
  }
  const value = Math.max(0, held) * Math.max(0, spot);
  if (shares <= 0n || held <= 0) return { avg: 0, value, pnl: value, pnlPct: 0 };
  const scaled = Number((cost * BigInt(held)) / shares);
  const pnl = value - scaled;
  return {
    avg: Math.floor(scaled / held),
    value,
    pnl,
    pnlPct: scaled > 0 ? (pnl / scaled) * 100 : 0,
  };
}

export function previewBuy(coinReserve: number, shareReserve: number, coinMicros: number): { sharesOut: number; spot: number } | null {
  if (coinMicros <= 0 || shareReserve <= 1 || coinReserve <= 0) return null;
  const coin = BigInt(coinReserve);
  const share = BigInt(shareReserve);
  const spend = BigInt(coinMicros);
  const k = coin * share;
  const nextCoin = coin + spend;
  let nextShare = k / nextCoin;
  if (nextCoin * nextShare < k) nextShare += 1n;
  if (nextShare <= 0n || nextShare >= share) return null;
  const sharesOut = share - nextShare;
  if (sharesOut <= 0n) return null;
  return { sharesOut: Number(sharesOut), spot: Number(nextCoin / nextShare) };
}

export function previewSell(coinReserve: number, shareReserve: number, shares: number): { coinMicros: number; spot: number } | null {
  if (shares <= 0 || shareReserve <= 0 || coinReserve <= 1) return null;
  const coin = BigInt(coinReserve);
  const share = BigInt(shareReserve);
  const sold = BigInt(shares);
  const k = coin * share;
  const nextShare = share + sold;
  let nextCoin = k / nextShare;
  if (nextShare * nextCoin < k) nextCoin += 1n;
  if (nextCoin <= 0n || nextCoin >= coin) return null;
  const coinMicros = coin - nextCoin;
  if (coinMicros <= 0n) return null;
  return { coinMicros: Number(coinMicros), spot: Number(nextCoin / nextShare) };
}

export function buildCandles(
  points: { priceMicros: number; timestamp: number; coinMicros?: number }[],
  frame: CandleFrame,
): Candle[] {
  if (points.length === 0) return [];
  const sorted = [...points].sort((a, b) => a.timestamp - b.timestamp);
  const span = Math.max(1, sorted[sorted.length - 1]!.timestamp - sorted[0]!.timestamp);
  const size = frame === '1m' ? 60_000 : frame === '5m' ? 300_000 : frame === '15m' ? 900_000 : Math.max(60_000, Math.floor(span / 36));
  const buckets = new Map<number, Candle>();
  for (const point of sorted) {
    const t = Math.floor(point.timestamp / size) * size;
    const existing = buckets.get(t);
    if (!existing) {
      buckets.set(t, {
        t,
        o: point.priceMicros,
        h: point.priceMicros,
        l: point.priceMicros,
        c: point.priceMicros,
        v: point.coinMicros ?? 0,
      });
    } else {
      existing.h = Math.max(existing.h, point.priceMicros);
      existing.l = Math.min(existing.l, point.priceMicros);
      existing.c = point.priceMicros;
      existing.v += point.coinMicros ?? 0;
    }
  }
  return [...buckets.values()];
}

export type BoardRow = {
  nft: Nft;
  market: Market;
  progress: number;
  lane: LaneId;
  ticker: string;
  blurb: string;
  cap: number;
  volume: number;
  change: { text: string; up: boolean };
  holders: number;
  txs: number;
};

export function toBoardRow(nft: Nft, market: Market): BoardRow {
  const progress = curveProgress(nft.shareSupply, market.shareReserve, market.issued);
  const spot = market.issued ? market.spotPriceMicros : 0;
  const open = market.issued ? market.openingPriceMicros : 0;
  return {
    nft,
    market,
    progress,
    lane: laneOf(progress, market.issued),
    ticker: tickerOf(nft.name, nft.description),
    blurb: blurbOf(nft.description),
    cap: market.issued ? marketCapMicros(spot, nft.shareSupply) : 0,
    volume: volumeMicros(market.trades),
    change: formatChange(spot, open),
    holders: holdersOf(market.trades, nft.shareSupply).length,
    txs: market.trades.length,
  };
}

export function matchesQuery(row: BoardRow, query: string): boolean {
  const q = query.trim().toLowerCase().replace(/^\$/, '');
  if (!q) return true;
  return row.nft.name.toLowerCase().includes(q) || row.ticker.toLowerCase().includes(q) || row.blurb.toLowerCase().includes(q);
}
