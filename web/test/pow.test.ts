import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { hashBlock, nextDifficulty, type Block } from '../server/pow.ts';

describe('proof of work', () => {
  it('steps difficulty toward a 10 second target and clamps to 1..6', () => {
    const fast = [0, 1_000, 2_000, 3_000, 4_000].map((timestamp, index) => ({
      index,
      timestamp,
      difficulty: 2,
    }));
    assert.equal(nextDifficulty(fast), 3);
    const slow = [0, 40_000, 80_000, 120_000, 160_000].map((timestamp, index) => ({
      index,
      timestamp,
      difficulty: 2,
    }));
    assert.equal(nextDifficulty(slow), 1);
    assert.equal(nextDifficulty(fast, { max: 2 }), 2);
    assert.equal(nextDifficulty([{ index: 0, timestamp: 0, difficulty: 2 }]), 2);
  });

  it('changes the hash when a block field is tampered', () => {
    const body = {
      index: 1,
      timestamp: 10,
      prevHash: 'ab',
      difficulty: 2,
      nonce: 4,
      miner: 'liam1' + '11'.repeat(20),
      reward: 50,
      txs: [],
    };
    const hash = hashBlock(body);
    assert.notEqual(hashBlock({ ...body, reward: 51 }), hash);
    const block: Block = { ...body, hash };
    const { hash: _hash, ...rest } = block;
    assert.equal(hashBlock(rest), hash);
  });
});
