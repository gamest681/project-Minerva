import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatMicros, parseAmount } from '../shared/format.ts';

const scale = 1_000_000n;

describe('coin amounts', () => {
  it('parses and formats micros without floating point', () => {
    assert.equal(parseAmount('1', scale), 1_000_000n);
    assert.equal(parseAmount('1.5', scale), 1_500_000n);
    assert.equal(parseAmount('0.000001', scale), 1n);
    assert.equal(formatMicros(1_500_000n, scale, 'SYM'), '1.5 SYM');
    assert.equal(formatMicros(1_000_000_000_000n, scale, 'SYM'), '1,000,000 SYM');
  });

  it('rejects extra fractional digits', () => {
    assert.throws(() => parseAmount('1.0000001', scale), /decimal/);
    assert.throws(() => parseAmount('1.2.3', scale), /decimal/);
  });
});
