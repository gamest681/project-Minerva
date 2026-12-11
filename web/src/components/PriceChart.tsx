import { formatAmount } from '@shared/format';

export type ChartPoint = { priceMicros: number; timestamp: number };

export function PriceChart({
  points,
  scale,
  symbol,
}: {
  points: ChartPoint[];
  scale: bigint;
  symbol: string;
}) {
  if (points.length === 0) {
    return (
      <p className="muted">Issue shares to open a market. The chart plots the spot price after each trade.</p>
    );
  }
  const width = 640;
  const height = 220;
  const pad = { l: 78, r: 16, t: 16, b: 28 };
  const prices = points.map((point) => point.priceMicros);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const span = Math.max(1, max - min);
  const yMin = min - span * 0.18;
  const yMax = max + span * 0.18;
  const innerW = width - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const xAt = (index: number) =>
    pad.l + (points.length === 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
  const yAt = (price: number) => pad.t + (1 - (price - yMin) / (yMax - yMin)) * innerH;
  const line = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${xAt(index).toFixed(1)} ${yAt(point.priceMicros).toFixed(1)}`)
    .join(' ');
  const area = `${line} L ${xAt(points.length - 1).toFixed(1)} ${(pad.t + innerH).toFixed(1)} L ${xAt(0).toFixed(1)} ${(pad.t + innerH).toFixed(1)} Z`;
  const high = formatAmount(BigInt(max), scale);
  const low = formatAmount(BigInt(min), scale);

  return (
    <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Spot price by trade" data-testid="price-chart">
      <text x={8} y={22} className="chart-label">
        {high} {symbol}
      </text>
      <path d={area} className="chart-area" />
      <path d={line} className="chart-line" />
      {points.map((point, index) => (
        <circle key={`${point.timestamp}-${index}`} cx={xAt(index)} cy={yAt(point.priceMicros)} r="3.6" className="chart-dot">
          <title>
            {formatAmount(BigInt(point.priceMicros), scale)} {symbol}
          </title>
        </circle>
      ))}
      <text x={8} y={height - 8} className="chart-label">
        {low} {symbol}
      </text>
    </svg>
  );
}
