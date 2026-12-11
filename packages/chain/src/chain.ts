import { buildGenesis, cloneBlock, difficultyForNextBlock, findNonce, hashBlock, meetsDifficulty, type Block, type BlockTemplate } from "./block.js";
import { blockRewardMicros, type CoinConfig } from "./config.js";
import { MAX_BLOCK_TXS, MAX_MEMPOOL } from "./constants.js";
import { addressFromPrivate, isAddress } from "./crypto.js";
import { applyReward, balanceOf, nonceOf } from "./state.js";
import { loadBlocks, saveBlocks } from "./store.js";
import { parseTx, type Tx } from "./tx.js";
import {
  applyTx,
  createWorld,
  listNfts,
  listShops,
  readMarket,
  readNft,
  readNonce,
  shopView,
  type MarketView,
  type NftView,
  type ShopView,
  type World,
} from "./world.js";

type ChainApply = { ok: true; world: World } | { ok: false; error: string };

export class ChainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChainError";
  }
}

export type AddTxResult =
  | { ok: true; id: string; tx: Tx; duplicate?: boolean }
  | { ok: false; error: string };

export type ConsiderResult = { adopted: boolean; reason: string };

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function applyBlock(block: Block, prev: Block, expectedDifficulty: number, world: World, config: CoinConfig): ChainApply {
  if (typeof block.index !== "number" || !Number.isSafeInteger(block.index) || block.index !== prev.index + 1) {
    return fail("bad index");
  }
  if (typeof block.prevHash !== "string" || block.prevHash !== prev.hash) return fail("bad previous hash");
  if (block.difficulty !== expectedDifficulty) return fail("bad difficulty");
  if (block.reward !== blockRewardMicros(config)) return fail("bad reward");
  if (typeof block.miner !== "string" || !isAddress(block.miner)) return fail("bad address");
  if (typeof block.timestamp !== "number" || !Number.isSafeInteger(block.timestamp) || block.timestamp < prev.timestamp) {
    return fail("bad timestamp");
  }
  if (!Array.isArray(block.txs)) return fail("tampered block");
  let hashed = "";
  try {
    hashed = hashBlock(block);
  } catch {
    return fail("tampered block");
  }
  if (typeof block.hash !== "string" || hashed !== block.hash) return fail("tampered block");
  if (!meetsDifficulty(block.hash, block.difficulty)) return fail("bad proof of work");

  const paid = applyReward(world.ledger, block.miner, block.reward);
  if (!paid.ok) return paid;
  let cursor: World = { ...world, ledger: paid.ledger };
  const seen = new Set<string>();
  for (const raw of block.txs) {
    const parsed = parseTx(raw);
    if (!parsed.ok) return parsed;
    if (seen.has(parsed.tx.id)) return fail("double spend");
    seen.add(parsed.tx.id);
    const moved = applyTx(cursor, parsed.tx);
    if (!moved.ok) return moved;
    cursor = moved.world;
  }
  return { ok: true, world: cursor };
}

export function validateChain(blocks: Block[], config: CoinConfig): ChainApply {
  if (blocks.length === 0) return fail("empty chain");
  const genesis = buildGenesis(config);
  if (blocks[0]?.hash !== genesis.hash) return fail("genesis mismatch");
  let check = "";
  try {
    check = hashBlock(blocks[0]!);
  } catch {
    return fail("genesis mismatch");
  }
  if (check !== genesis.hash) return fail("genesis mismatch");
  let world = createWorld(config);
  for (let i = 1; i < blocks.length; i += 1) {
    const expected = difficultyForNextBlock(blocks.slice(0, i));
    const applied = applyBlock(blocks[i]!, blocks[i - 1]!, expected, world, config);
    if (!applied.ok) return applied;
    world = applied.world;
  }
  return { ok: true, world };
}

export class Chain {
  readonly config: CoinConfig;
  private blocks: Block[];
  private mempool: Tx[] = [];
  private world: World;
  private mineLock: Promise<void> = Promise.resolve();
  private readonly dataDir?: string;

  private constructor(config: CoinConfig, blocks: Block[], world: World, dataDir?: string) {
    this.config = config;
    this.blocks = blocks;
    this.world = world;
    this.dataDir = dataDir;
  }

  static open(config: CoinConfig, dataDir?: string): Chain {
    const genesis = buildGenesis(config);
    if (!dataDir) {
      return new Chain(config, [genesis], createWorld(config));
    }
    const loaded = loadBlocks(dataDir);
    if (!loaded || loaded.length === 0) {
      const chain = new Chain(config, [genesis], createWorld(config), dataDir);
      chain.save();
      return chain;
    }
    const verdict = validateChain(loaded, config);
    if (!verdict.ok) throw new ChainError(`stored chain rejected: ${verdict.error}`);
    return new Chain(config, loaded, verdict.world, dataDir);
  }

  get height(): number {
    return this.blocks[this.blocks.length - 1]!.index;
  }

  get tipHash(): string {
    return this.blocks[this.blocks.length - 1]!.hash;
  }

  faucetAddress(): string {
    return addressFromPrivate(this.config.faucetPrivateKey);
  }

  blockList(): Block[] {
    return this.blocks.map(cloneBlock);
  }

  mempoolTxs(): Tx[] {
    return this.mempool.map((tx) => ({ ...tx }));
  }

  balance(address: string): number {
    return balanceOf(this.world.ledger, address.toLowerCase());
  }

  nonce(address: string): number {
    return nonceOf(this.world.ledger, address.toLowerCase());
  }

  nextNonce(address: string): number {
    return readNonce(this.previewWorld(), address.toLowerCase());
  }

  nfts(): NftView[] {
    return listNfts(this.world);
  }

  nft(id: string): NftView | undefined {
    return readNft(this.world, id.toLowerCase());
  }

  market(id: string, address?: string): MarketView | undefined {
    return readMarket(this.world, id.toLowerCase(), address?.toLowerCase());
  }

  shops(): ShopView[] {
    return listShops(this.world);
  }

  shop(id: string): ShopView | undefined {
    return shopView(this.world, id.toLowerCase());
  }

  confirmedTxs(): Tx[] {
    const txs: Tx[] = [];
    for (const block of this.blocks) txs.push(...block.txs);
    return txs.reverse().map((tx) => ({ ...tx }));
  }

  findTx(id: string): { tx: Tx; confirmed: boolean; blockHash?: string; blockIndex?: number } | undefined {
    for (const block of this.blocks) {
      const tx = block.txs.find((item) => item.id === id);
      if (tx) return { tx: { ...tx }, confirmed: true, blockHash: block.hash, blockIndex: block.index };
    }
    const pending = this.mempool.find((item) => item.id === id);
    if (pending) return { tx: { ...pending }, confirmed: false };
    return undefined;
  }

  addressInfo(address: string): { address: string; balance: number; nonce: number; txs: Tx[]; pending: Tx[] } {
    const id = address.toLowerCase();
    const touches = (tx: Tx) => tx.from === id || ("to" in tx && tx.to === id);
    return {
      address: id,
      balance: this.balance(id),
      nonce: this.nonce(id),
      txs: this.confirmedTxs().filter(touches).reverse(),
      pending: this.mempool.filter(touches).map((tx) => ({ ...tx })),
    };
  }

  faucetBlocked(address: string, now: number): boolean {
    const faucet = this.faucetAddress();
    const drip = this.config.faucetDripCoins * this.config.microsPerCoin;
    const recent = (tx: Tx) =>
      !("type" in tx) && tx.from === faucet && tx.to === address && tx.amount === drip && now - tx.timestamp < this.config.faucetCooldownMs;
    if (this.mempool.some(recent)) return true;
    return this.blocks.some((block) => block.txs.some(recent));
  }

  blockByHash(hash: string): Block | undefined {
    const found = this.blocks.find((block) => block.hash === hash.toLowerCase());
    return found ? cloneBlock(found) : undefined;
  }

  addTx(input: unknown): AddTxResult {
    const parsed = parseTx(input);
    if (!parsed.ok) return parsed;
    const tx = parsed.tx;
    if (this.knownTx(tx.id)) return { ok: true, id: tx.id, tx, duplicate: true };
    if (this.mempool.length >= MAX_MEMPOOL) return fail("mempool full");
    if (this.mempool.some((pending) => pending.from === tx.from && pending.nonce === tx.nonce)) {
      return fail("double spend");
    }
    const preview = this.previewWorld();
    const applied = applyTx(preview, tx);
    if (!applied.ok) return applied;
    this.mempool.push(tx);
    return { ok: true, id: tx.id, tx };
  }

  considerBlocks(incoming: unknown): ConsiderResult {
    try {
      const blocks = copyBlocks(incoming);
      if (!blocks) return { adopted: false, reason: "bad blocks" };
      if (blocks.length === 0) return { adopted: false, reason: "empty chain" };
      let candidate: Block[];
      const first = blocks[0]!;
      if (first.index === 0) {
        candidate = blocks;
      } else {
        const parent = this.blocks.findIndex((block) => block.hash === first.prevHash);
        if (parent < 0) return { adopted: false, reason: "does not connect" };
        candidate = this.blocks.slice(0, parent + 1).concat(blocks);
      }
      if (candidate.length <= this.blocks.length) return { adopted: false, reason: "not longer" };
      const verdict = validateChain(candidate, this.config);
      if (!verdict.ok) return { adopted: false, reason: verdict.error };
      this.blocks = candidate.map(cloneBlock);
      this.world = verdict.world;
      this.reconcileMempool();
      this.save();
      return { adopted: true, reason: "longer valid chain" };
    } catch (err) {
      const reason = err instanceof Error ? err.message : "bad blocks";
      return { adopted: false, reason };
    }
  }

  async mine(address: string, signal?: AbortSignal): Promise<Block> {
    const previous = this.mineLock;
    let release = () => {};
    this.mineLock = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await this.mineUnlocked(address, signal);
    } finally {
      release();
    }
  }

  private async mineUnlocked(address: string, signal?: AbortSignal): Promise<Block> {
    const miner = address.toLowerCase();
    if (!isAddress(miner)) throw new ChainError("bad address");
    let bump = 0;
    while (!signal?.aborted) {
      const template = this.prepare(miner, bump);
      const prev = template.prevHash;
      const found = await findNonce(template, {
        signal,
        stale: () => this.tipHash !== prev,
      });
      if (found.kind === "aborted") break;
      if (found.kind !== "found") {
        if (this.tipHash !== prev) continue;
        bump += 1;
        continue;
      }
      if (this.tipHash !== prev) continue;
      const expected = difficultyForNextBlock(this.blocks);
      const applied = applyBlock(found.block, this.blocks[this.blocks.length - 1]!, expected, this.world, this.config);
      if (!applied.ok) {
        bump += 1;
        continue;
      }
      this.blocks.push(found.block);
      this.world = applied.world;
      const ids = new Set(found.block.txs.map((tx) => tx.id));
      this.mempool = this.mempool.filter((tx) => !ids.has(tx.id));
      this.reconcileMempool();
      this.save();
      return found.block;
    }
    throw new ChainError("mining stopped");
  }

  private prepare(miner: string, bump: number): BlockTemplate {
    const tip = this.blocks[this.blocks.length - 1]!;
    const included: Tx[] = [];
    const drop: string[] = [];
    let world = this.world;
    for (const tx of this.mempool) {
      if (included.length >= MAX_BLOCK_TXS) break;
      const applied = applyTx(world, tx);
      if (!applied.ok) {
        if (applied.error === "double spend") drop.push(tx.id);
        continue;
      }
      included.push(tx);
      world = applied.world;
    }
    if (drop.length > 0) {
      const gone = new Set(drop);
      this.mempool = this.mempool.filter((tx) => !gone.has(tx.id));
    }
    const timestamp = Math.max(Date.now(), tip.timestamp) + bump;
    return {
      index: tip.index + 1,
      timestamp,
      prevHash: tip.hash,
      difficulty: difficultyForNextBlock(this.blocks),
      miner,
      reward: blockRewardMicros(this.config),
      txs: included,
    };
  }

  private previewWorld(): World {
    let world = this.world;
    for (const tx of this.mempool) {
      const applied = applyTx(world, tx);
      if (applied.ok) world = applied.world;
    }
    return world;
  }

  private knownTx(id: string): boolean {
    if (this.mempool.some((tx) => tx.id === id)) return true;
    return this.blocks.some((block) => block.txs.some((tx) => tx.id === id));
  }

  private reconcileMempool(): void {
    const kept: Tx[] = [];
    let world = this.world;
    for (const tx of this.mempool) {
      if (this.blocks.some((block) => block.txs.some((item) => item.id === tx.id))) continue;
      const applied = applyTx(world, tx);
      if (!applied.ok) continue;
      kept.push(tx);
      world = applied.world;
    }
    this.mempool = kept;
  }

  private save(): void {
    if (!this.dataDir) return;
    saveBlocks(this.dataDir, this.blocks);
  }
}

function copyBlocks(input: unknown): Block[] | null {
  if (!Array.isArray(input)) return null;
  const blocks: Block[] = [];
  for (const item of input) {
    if (!item || typeof item !== "object") return null;
    const block = item as Block;
    if (!Array.isArray(block.txs)) return null;
    blocks.push(cloneBlock(block));
  }
  return blocks;
}
