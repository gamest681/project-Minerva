import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCandles, curveProgress, laneOf, previewBuy, tickerOf } from '../src/lib/market.ts';

describe('trench lanes', () => {
  it('splits the curve into fresh, stretch, and graduated', () => {
    assert.equal(laneOf(curveProgress(1_000_000, 952_000, true), true), 'fresh');
    assert.equal(laneOf(curveProgress(1_000_000, 700_000, true), true), 'stretch');
    assert.equal(laneOf(curveProgress(1_000_000, 600_000, true), true), 'graduated');
    assert.equal(laneOf(0, false), 'fresh');
  });

  it('reads a ticker from the description and buckets candles', () => {
    assert.equal(tickerOf('Neon Koi', '$KOI A glowing koi.'), 'KOI');
    const candles = buildCandles(
      [
        { priceMicros: 1000, timestamp: 0, coinMicros: 10 },
        { priceMicros: 1400, timestamp: 30_000, coinMicros: 12 },
        { priceMicros: 1100, timestamp: 90_000, coinMicros: 8 },
      ],
      '1m',
    );
    assert.equal(candles.length, 2);
    assert.equal(candles[0]?.h, 1400);
    assert.equal(candles[1]?.c, 1100);
  });

  it('estimates a buy without emptying the share reserve', () => {
    const preview = previewBuy(1_000_000_000, 1_000_000, 10_000_000);
    assert.ok(preview);
    assert.ok(preview.sharesOut > 0);
    assert.ok(preview.sharesOut < 1_000_000);
  });
});
