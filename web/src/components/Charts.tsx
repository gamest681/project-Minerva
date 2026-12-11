import { useMemo, useState, type MouseEvent } from 'react';
import { compactMicros, type Candle, type CandleFrame } from '../lib/market';

export function Sparkline({ points, up }: { points: number[]; up: boolean }) {
  const d = useMemo(() => {
    if (points.length < 2) return '';
    const min = Math.min(...points);
    const max = Math.max(...points);
    const span = Math.max(1, max - min);
    return points
      .map((point, index) => {
        const x = (index / (points.length - 1)) * 72;
        const y = 22 - ((point - min) / span) * 18;
        return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [points]);
  return (
    <svg className="spark" viewBox="0 0 72 24" aria-hidden="true">
      <path d={d} className={up ? 'spark-up' : 'spark-down'} />
    </svg>
  );
}

const FRAMES: CandleFrame[] = ['1m', '5m', '15m', 'all'];

export function CandleChart({
  candles,
  frame,
  onFrame,
  scale,
}: {
  candles: Candle[];
  frame: CandleFrame;
  onFrame: (frame: CandleFrame) => void;
  scale: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 760;
  const height = 390;
  const pad = { l: 8, r: 68, t: 16, b: 22 };
  const volH = 72;
  const gap = 10;
  const plotB = height - pad.b - volH - gap;
  const plotH = plotB - pad.t;
  const innerW = width - pad.l - pad.r;
  const prices = candles.flatMap((candle) => [candle.h, candle.l]);
  const min = prices.length ? Math.min(...prices) : 0;
  const max = prices.length ? Math.max(...prices) : 1;
  const span = Math.max(1, max - min);
  const yMin = min - span * 0.08;
  const yMax = max + span * 0.08;
  const yAt = (price: number) => pad.t + (1 - (price - yMin) / (yMax - yMin)) * plotH;
  const slot = candles.length > 0 ? innerW / candles.length : innerW;
  const bodyW = Math.max(3, Math.min(14, slot * 0.62));
  const maxVol = Math.max(1, ...candles.map((candle) => candle.v));
  const active = hover !== null ? candles[hover] : candles[candles.length - 1];

  function onMove(event: MouseEvent<SVGSVGElement>) {
    if (candles.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * width;
    const index = Math.min(candles.length - 1, Math.max(0, Math.floor((x - pad.l) / slot)));
    setHover(index);
  }

  return (
    <div className="chart-panel" data-testid="candle-chart">
      <div className="chart-bar">
        <div className="pills" role="group" aria-label="Chart range">
          {FRAMES.map((item) => (
            <button key={item} type="button" className={item === frame ? 'pill on' : 'pill'} onClick={() => onFrame(item)}>
              {item === 'all' ? 'All' : item}
            </button>
          ))}
        </div>
        {active ? (
          <p className="chart-read num">
            O {compactMicros(active.o, scale)} H {compactMicros(active.h, scale)} L {compactMicros(active.l, scale)} C{' '}
            {compactMicros(active.c, scale)} V {compactMicros(active.v, scale)}
          </p>
        ) : (
          <p className="chart-read">Waiting for trades</p>
        )}
      </div>
      <svg
        className="candles"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Price and volume"
        onMouseMove={onMove}
        onMouseLeave={() => setHover(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((step) => {
          const price = yMin + (yMax - yMin) * (1 - step);
          const y = yAt(price);
          return (
            <g key={step}>
              <line x1={pad.l} x2={width - pad.r} y1={y} y2={y} className="grid-line" />
              <text x={width - pad.r + 6} y={y + 4} className="axis">
                {compactMicros(price, scale)}
              </text>
            </g>
          );
        })}
        {candles.map((candle, index) => {
          const x = pad.l + index * slot + slot / 2;
          const up = candle.c >= candle.o;
          const color = up ? '#16c784' : '#ea3943';
          const high = yAt(candle.h);
          const low = yAt(candle.l);
          const open = yAt(candle.o);
          const close = yAt(candle.c);
          const top = Math.min(open, close);
          const barH = Math.max(1, Math.abs(close - open));
          const vol = (candle.v / maxVol) * volH;
          return (
            <g key={candle.t}>
              <line x1={x} x2={x} y1={high} y2={low} stroke={color} strokeWidth="1.2" />
              <rect x={x - bodyW / 2} y={top} width={bodyW} height={barH} fill={color} />
              <rect x={x - bodyW / 2} y={height - pad.b - vol} width={bodyW} height={vol} fill={color} opacity="0.45" />
            </g>
          );
        })}
        {hover !== null && candles[hover] ? (
          <line
            x1={pad.l + hover * slot + slot / 2}
            x2={pad.l + hover * slot + slot / 2}
            y1={pad.t}
            y2={height - pad.b}
            className="cross"
          />
        ) : null}
      </svg>
    </div>
  );
}
