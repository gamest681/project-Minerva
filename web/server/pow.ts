import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { canonicalJson } from '../shared/crypto.ts';
import type { Transfer } from '../shared/crypto.ts';

export type BlockBody = {
  index: number;
  timestamp: number;
  prevHash: string;
  difficulty: number;
  nonce: number;
  miner: string;
  reward: number;
  txs: Transfer[];
};

export type Block = BlockBody & { hash: string };

export function hashBlock(body: BlockBody): string {
  return bytesToHex(sha256(utf8ToBytes(canonicalJson(body))));
}

export function proofOfWork(body: Omit<BlockBody, 'nonce'>, difficulty: number): { nonce: number; hash: string } {
  if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 6) {
    throw new Error('Difficulty must be from 1 to 6');
  }
  const prefix = '0'.repeat(difficulty);
  const limit = difficulty <= 3 ? 2_000_000 : 30_000_000;
  for (let nonce = 0; nonce < limit; nonce += 1) {
    const hash = hashBlock({ ...body, nonce });
    if (hash.startsWith(prefix)) return { nonce, hash };
  }
  throw new Error('Proof of work did not finish');
}

export function nextDifficulty(
  blocks: { index: number; timestamp: number; difficulty: number }[],
  opts?: { min?: number; max?: number; targetMs?: number; window?: number },
): number {
  const min = opts?.min ?? 1;
  const max = opts?.max ?? 6;
  const targetMs = opts?.targetMs ?? 10_000;
  const window = opts?.window ?? 5;
  const clamp = (value: number) => Math.min(max, Math.max(min, value));
  if (blocks.length === 0) return clamp(2);
  const tip = blocks[blocks.length - 1];
  const nextIndex = tip.index + 1;
  if (nextIndex % window !== 0 || blocks.length < window) return clamp(tip.difficulty);
  const earlier = blocks[blocks.length - window];
  const span = tip.timestamp - earlier.timestamp;
  const expected = window * targetMs;
  let difficulty = tip.difficulty;
  if (span > 0 && span < expected / 2) difficulty += 1;
  else if (span > expected * 2) difficulty -= 1;
  return clamp(difficulty);
}
