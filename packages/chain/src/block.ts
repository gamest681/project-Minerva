import { canonicalJson } from "./canonical.js";
import { ADJUST_EVERY, GENESIS_DIFFICULTY, GENESIS_PREV_HASH, GENESIS_TIMESTAMP, MAX_DIFFICULTY, MIN_DIFFICULTY, TARGET_BLOCK_MS } from "./constants.js";
import { addressFromPrivate, sha256Hex } from "./crypto.js";
import type { CoinConfig } from "./config.js";
import type { Tx } from "./tx.js";

export type Block = {
  index: number;
  timestamp: number;
  prevHash: string;
  difficulty: number;
  nonce: number;
  miner: string;
  reward: number;
  txs: Tx[];
  hash: string;
};

export type BlockTemplate = {
  index: number;
  timestamp: number;
  prevHash: string;
  difficulty: number;
  miner: string;
  reward: number;
  txs: Tx[];
};

type TimedBlock = { index: number; timestamp: number; difficulty: number };

const ZERO_PREFIX = ["", "0", "00", "000", "0000", "00000", "000000"];

export function meetsDifficulty(hash: string, difficulty: number): boolean {
  const prefix = ZERO_PREFIX[difficulty];
  if (!prefix) return false;
  return hash.startsWith(prefix);
}

function divRound(numerator: number, denominator: number): number {
  return Math.floor((numerator + Math.floor(denominator / 2)) / denominator);
}

/**
 * Difficulty of the block that will follow `prefix`.
 * At indexes 5, 10, 15, ... compare the time from block index-5 to the tip
 * with 5 * 10 seconds. New difficulty is round(old * expected / actual), clamped to 1..6.
 * A zero-length window jumps to the maximum because blocks were faster than the clock.
 */
export function difficultyForNextBlock(prefix: readonly TimedBlock[]): number {
  if (prefix.length === 0) throw new Error("empty prefix");
  const tip = prefix[prefix.length - 1]!;
  const nextIndex = tip.index + 1;
  if (nextIndex % ADJUST_EVERY !== 0) return tip.difficulty;
  if (prefix.length < ADJUST_EVERY) return tip.difficulty;
  const start = prefix[prefix.length - ADJUST_EVERY]!;
  const actual = tip.timestamp - start.timestamp;
  const expected = ADJUST_EVERY * TARGET_BLOCK_MS;
  if (!Number.isSafeInteger(actual) || actual <= 0) return MAX_DIFFICULTY;
  const scaled = divRound(tip.difficulty * expected, actual);
  if (scaled < MIN_DIFFICULTY) return MIN_DIFFICULTY;
  if (scaled > MAX_DIFFICULTY) return MAX_DIFFICULTY;
  return scaled;
}

const LOWER_KEYS = new Set(["from", "to", "publicKey", "signature", "nftId", "shopId", "listingId"]);

/** Hash preimage omits the derived id. Transfer fields stay the published set. */
function txView(tx: Tx): Record<string, unknown> {
  const view: Record<string, unknown> = {};
  const record = tx as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === "id") continue;
    const value = record[key];
    view[key] = typeof value === "string" && LOWER_KEYS.has(key) ? value.toLowerCase() : value;
  }
  return view;
}

/** Hash preimage is the block without `hash`, and each tx without `id`. */
export function hashBlock(block: BlockTemplate & { nonce: number; hash?: string }): string {
  const body = {
    index: block.index,
    timestamp: block.timestamp,
    prevHash: block.prevHash,
    difficulty: block.difficulty,
    nonce: block.nonce,
    miner: block.miner,
    reward: block.reward,
    txs: block.txs.map(txView),
  };
  return sha256Hex(canonicalJson(body));
}

export function cloneBlock(block: Block): Block {
  return { ...block, txs: block.txs.map((tx) => ({ ...tx })) };
}

const genesisCache = new Map<string, Block>();

export function buildGenesis(config: CoinConfig): Block {
  const cached = genesisCache.get(config.faucetPrivateKey);
  if (cached) return cloneBlock(cached);
  const template: BlockTemplate = {
    index: 0,
    timestamp: GENESIS_TIMESTAMP,
    prevHash: GENESIS_PREV_HASH,
    difficulty: GENESIS_DIFFICULTY,
    miner: addressFromPrivate(config.faucetPrivateKey),
    reward: 0,
    txs: [],
  };
  let nonce = 0;
  let hash = "";
  while (!meetsDifficulty(hash, GENESIS_DIFFICULTY)) {
    hash = hashBlock({ ...template, nonce });
    if (meetsDifficulty(hash, GENESIS_DIFFICULTY)) break;
    nonce += 1;
  }
  const genesis: Block = { ...template, nonce, hash };
  genesisCache.set(config.faucetPrivateKey, genesis);
  return cloneBlock(genesis);
}

export type NonceSearch =
  | { kind: "found"; block: Block }
  | { kind: "stale" }
  | { kind: "aborted" }
  | { kind: "exhausted" };

export async function findNonce(
  template: BlockTemplate,
  opts?: { signal?: AbortSignal; stale?: () => boolean; maxAttempts?: number },
): Promise<NonceSearch> {
  const max = opts?.maxAttempts ?? 50_000_000;
  let nonce = 0;
  while (nonce < max) {
    if (opts?.signal?.aborted) return { kind: "aborted" };
    if (opts?.stale?.()) return { kind: "stale" };
    const hash = hashBlock({ ...template, nonce });
    if (meetsDifficulty(hash, template.difficulty)) {
      return { kind: "found", block: { ...template, nonce, hash, txs: template.txs.map((tx) => ({ ...tx })) } };
    }
    nonce += 1;
    if ((nonce & 1023) === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }
  return { kind: "exhausted" };
}
