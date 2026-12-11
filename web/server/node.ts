import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import {
  isAddress,
  signTransfer,
  transferId,
  verifyTransfer,
  walletFromPrivateKey,
  type Transfer,
  type WalletAccount,
} from '../shared/crypto.ts';
import type { LoadedCoin } from './coin.ts';
import { HttpError } from './errors.ts';
import { openMarket, quoteBuy, quoteSell, spotPrice as localSpotPrice, type Market } from './amm.ts';
import { hashBlock, nextDifficulty, proofOfWork, type Block } from './pow.ts';

const MAX_SUPPLY = 1_000_000n;
const SAFE = BigInt(Number.MAX_SAFE_INTEGER);

export type Trade = {
  nftId: string;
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

export type Listing = {
  id: string;
  shopId: string;
  nftId: string;
  priceMicros: number;
  seller: string;
  active: boolean;
};

export type Shop = {
  id: string;
  name: string;
  description: string;
  owner: string;
  listings: Listing[];
};

type MarketBook = Market & { trades: Trade[] };

function num(value: bigint, label = 'Amount'): number {
  if (value < 0n || value > SAFE) throw new HttpError(400, `${label} is too large`);
  return Number(value);
}

function poolAddress(nftId: string): string {
  const hash = sha256(utf8ToBytes(`minerva-share-pool:${nftId}`));
  return `liam1${bytesToHex(hash.slice(0, 20))}`;
}

function cleanName(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim() === '' || value.trim().length > 60) {
    throw new HttpError(400, `${label} must be 1–60 characters`);
  }
  return value.trim();
}

function cleanDescription(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > 280) {
    throw new HttpError(400, 'Description must be at most 280 characters');
  }
  return value.trim();
}

const DATA_IMAGE = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;

function cleanImage(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value !== 'string' || value.length > 180_000) throw new HttpError(400, 'Image URL is too long');
  if (DATA_IMAGE.test(value)) return value;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(400, 'Image URL must be an http(s) URL or an image data URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new HttpError(400, 'Image URL must be an http(s) URL or an image data URL');
  }
  return value;
}

function asMicros(value: unknown, label: string): bigint {
  if (typeof value === 'string' && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new HttpError(400, `${label} must be a non-negative integer`);
  }
  return BigInt(value);
}

function asPositiveInt(value: unknown, label: string): bigint {
  const parsed = asMicros(value, label);
  if (parsed <= 0n) throw new HttpError(400, `${label} must be positive`);
  return parsed;
}

export class DemoNode {
  readonly port: number;
  readonly peerUrls: string[];
  private readonly clock: () => number;
  private readonly maxDifficulty: number;
  private readonly balances = new Map<string, bigint>();
  private readonly nonces = new Map<string, number>();
  private readonly blocks: Block[] = [];
  private readonly byHash = new Map<string, Block>();
  private mempool: Transfer[] = [];
  private readonly lastFaucet = new Map<string, number>();
  private readonly nftRecords = new Map<string, Nft>();
  private readonly markets = new Map<string, MarketBook>();
  private readonly shareBalances = new Map<string, Map<string, bigint>>();
  private readonly shopRecords = new Map<string, Shop>();
  private readonly listings = new Map<string, Listing>();
  private nftSeq = 0;
  private shopSeq = 0;
  private listingSeq = 0;
  private autoTimer: ReturnType<typeof setInterval> | null = null;
  private autoAddress: string | null = null;
  spotPrice: (market: { coinReserve: bigint; shareReserve: bigint }) => bigint = localSpotPrice;

  constructor(opts: {
    coin: LoadedCoin;
    port: number;
    peerPorts?: number[];
    clock?: () => number;
    maxDifficulty?: number;
  }) {
    this.coin = opts.coin;
    this.port = opts.port;
    this.peerUrls = (opts.peerPorts ?? []).map((port) => `http://127.0.0.1:${port}`);
    this.clock = opts.clock ?? (() => Date.now());
    this.maxDifficulty = opts.maxDifficulty ?? 2;
    this.balances.set(opts.coin.faucet.address, opts.coin.genesisMicros);
    const genesis = this.seal({
      index: 0,
      timestamp: 0,
      prevHash: '0'.repeat(64),
      difficulty: 2,
      miner: opts.coin.faucet.address,
      reward: 0,
      txs: [],
    });
    this.blocks.push(genesis);
    this.byHash.set(genesis.hash, genesis);
  }

  readonly coin: LoadedCoin;

  stop(): void {
    if (this.autoTimer) clearInterval(this.autoTimer);
    this.autoTimer = null;
    this.autoAddress = null;
  }

  private now(): number {
    return this.clock();
  }

  private tip(): Block {
    return this.blocks[this.blocks.length - 1];
  }

  private balanceOf(address: string): bigint {
    return this.balances.get(address) ?? 0n;
  }

  private nonceOf(address: string): number {
    return this.nonces.get(address) ?? 0;
  }

  private reserved(address: string): bigint {
    return this.mempool
      .filter((tx) => tx.from === address)
      .reduce((sum, tx) => sum + BigInt(tx.amount), 0n);
  }

  private available(address: string): bigint {
    const value = this.balanceOf(address) - this.reserved(address);
    return value > 0n ? value : 0n;
  }

  private addBalance(address: string, delta: bigint): void {
    const next = this.balanceOf(address) + delta;
    if (next < 0n) throw new HttpError(400, 'Balance is too low');
    this.balances.set(address, next);
  }

  private sharesOf(nftId: string, address: string): bigint {
    return this.shareBalances.get(nftId)?.get(address) ?? 0n;
  }

  private addShares(nftId: string, address: string, delta: bigint): void {
    const book = this.shareBalances.get(nftId) ?? new Map<string, bigint>();
    const next = (book.get(address) ?? 0n) + delta;
    if (next < 0n) throw new HttpError(400, 'Share balance is too low');
    book.set(address, next);
    this.shareBalances.set(nftId, book);
  }

  private seal(body: Omit<Block, 'hash' | 'nonce'>): Block {
    const { nonce, hash } = proofOfWork(body, body.difficulty);
    const block = { ...body, nonce, hash };
    if (hashBlock({ ...body, nonce }) !== hash) throw new Error('Block hash mismatch');
    return block;
  }

  private account(privateKey: unknown): WalletAccount {
    if (typeof privateKey !== 'string') throw new HttpError(400, 'privateKey is required');
    try {
      return walletFromPrivateKey(privateKey);
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : 'Invalid private key');
    }
  }

  private requireAddress(address: unknown): string {
    if (typeof address !== 'string' || !isAddress(address)) {
      throw new HttpError(400, 'Address must be a liam1 test address');
    }
    return address;
  }

  private assertNoPending(address: string): void {
    if (this.mempool.some((tx) => tx.from === address)) {
      throw new HttpError(400, 'Mine a block to confirm the waiting transfer first');
    }
  }

  health() {
    const tip = this.tip();
    return {
      ok: true,
      height: tip.index,
      port: this.port,
      mempool: this.mempool.length,
      difficulty: tip.difficulty,
      network: 'minerva-test',
    };
  }

  configPublic() {
    const coin = this.coin;
    return {
      name: coin.name,
      symbol: coin.symbol,
      microsPerCoin: num(coin.microsPerCoin),
      blockRewardMicros: num(coin.blockRewardMicros),
      faucetDripMicros: num(coin.faucetDripMicros),
      virtualLiquidityMicros: num(coin.virtualLiquidityMicros),
      faucetCooldownMs: coin.faucetCooldownMs,
      faucetAddress: coin.faucet.address,
      network: 'minerva-test',
    };
  }

  chain() {
    const tip = this.tip();
    return { height: tip.index, difficulty: tip.difficulty, blocks: this.blocks };
  }

  blockByHash(hash: string): Block {
    const block = this.byHash.get(hash);
    if (!block) throw new HttpError(404, 'Block not found');
    return block;
  }

  mempoolView() {
    return { txs: this.mempool };
  }

  peers() {
    return { peers: this.peerUrls };
  }

  balance(address: string) {
    const valid = this.requireAddress(address);
    return { address: valid, balance: num(this.balanceOf(valid)), nonce: this.nonceOf(valid) };
  }

  addressInfo(address: string) {
    const valid = this.requireAddress(address);
    const txs = this.confirmedTxs().filter((tx) => tx.from === valid || tx.to === valid);
    const pending = this.mempool.filter((tx) => tx.from === valid || tx.to === valid);
    return {
      address: valid,
      balance: num(this.balanceOf(valid)),
      nonce: this.nonceOf(valid),
      txs,
      pending,
    };
  }

  txById(id: string) {
    for (const block of this.blocks) {
      const tx = block.txs.find((item) => item.id === id);
      if (tx) return { tx, confirmed: true, blockHash: block.hash, blockIndex: block.index };
    }
    const pending = this.mempool.find((item) => item.id === id);
    if (pending) return { tx: pending, confirmed: false };
    throw new HttpError(404, 'Transaction not found');
  }

  txs() {
    return { txs: this.confirmedTxs().slice().reverse() };
  }

  private confirmedTxs(): Transfer[] {
    return this.blocks.flatMap((block) => block.txs);
  }

  submitTx(body: unknown): Transfer {
    if (!body || typeof body !== 'object') throw new HttpError(400, 'Transaction body is required');
    const raw = body as Partial<Transfer>;
    if (raw.type !== 'transfer') throw new HttpError(400, 'Only transfer transactions are accepted');
    const amount = asPositiveInt(raw.amount, 'amount');
    if (!Number.isSafeInteger(raw.nonce) || (raw.nonce ?? -1) < 0) {
      throw new HttpError(400, 'nonce must be a non-negative integer');
    }
    if (!Number.isSafeInteger(raw.timestamp)) throw new HttpError(400, 'timestamp must be an integer');
    if (typeof raw.publicKey !== 'string' || typeof raw.signature !== 'string') {
      throw new HttpError(400, 'publicKey and signature are required');
    }
    const payload = {
      type: 'transfer' as const,
      from: this.requireAddress(raw.from),
      to: this.requireAddress(raw.to),
      amount: num(amount),
      nonce: raw.nonce as number,
      timestamp: raw.timestamp as number,
      publicKey: raw.publicKey,
    };
    const id = typeof raw.id === 'string' && raw.id ? raw.id : transferId(payload);
    const signed: Transfer = { ...payload, signature: raw.signature, id };
    if (!verifyTransfer(signed)) throw new HttpError(400, 'Signature is not valid');
    if (signed.nonce !== this.nonceOf(signed.from)) {
      throw new HttpError(400, 'Nonce does not match this account');
    }
    if (this.mempool.some((item) => item.from === signed.from || item.id === signed.id)) {
      throw new HttpError(400, 'A transfer from this account is already waiting');
    }
    if (this.available(signed.from) < BigInt(signed.amount)) {
      throw new HttpError(400, 'Balance is too low');
    }
    this.mempool.push(signed);
    return signed;
  }

  private collectValidTxs(): Transfer[] {
    const balances = new Map(this.balances);
    const nonces = new Map(this.nonces);
    const chosen: Transfer[] = [];
    const ranked = [...this.mempool].sort((a, b) => a.timestamp - b.timestamp || a.id.localeCompare(b.id));
    for (const tx of ranked) {
      const expect = nonces.get(tx.from) ?? 0;
      if (!verifyTransfer(tx) || tx.nonce !== expect) continue;
      const funds = balances.get(tx.from) ?? 0n;
      if (funds < BigInt(tx.amount)) continue;
      balances.set(tx.from, funds - BigInt(tx.amount));
      balances.set(tx.to, (balances.get(tx.to) ?? 0n) + BigInt(tx.amount));
      nonces.set(tx.from, expect + 1);
      chosen.push(tx);
    }
    return chosen;
  }

  mine(address: unknown): Block {
    const miner = this.requireAddress(address);
    const txs = this.collectValidTxs();
    const prev = this.tip();
    const difficulty = nextDifficulty(this.blocks, { max: this.maxDifficulty });
    const reward = num(this.coin.blockRewardMicros, 'Block reward');
    const block = this.seal({
      index: prev.index + 1,
      timestamp: this.now(),
      prevHash: prev.hash,
      difficulty,
      miner,
      reward,
      txs,
    });
    this.applyBlock(block);
    return block;
  }

  private applyBlock(block: Block): void {
    const included = new Set(block.txs.map((tx) => tx.id));
    for (const tx of block.txs) {
      this.addBalance(tx.from, -BigInt(tx.amount));
      this.addBalance(tx.to, BigInt(tx.amount));
      this.nonces.set(tx.from, tx.nonce + 1);
    }
    if (block.reward > 0) this.addBalance(block.miner, BigInt(block.reward));
    this.blocks.push(block);
    this.byHash.set(block.hash, block);
    this.mempool = this.mempool.filter((tx) => !included.has(tx.id));
  }

  autoMine() {
    return { on: this.autoTimer !== null, address: this.autoAddress };
  }

  setAutoMine(address: unknown, on: unknown) {
    this.stop();
    if (on !== true) return { on: false, address: null };
    const miner = this.requireAddress(address);
    this.autoAddress = miner;
    this.autoTimer = setInterval(() => {
      try {
        this.mine(miner);
      } catch (error) {
        console.error(`[${this.port}] auto-mine failed`, error instanceof Error ? error.message : error);
      }
    }, 5_000);
    this.autoTimer.unref?.();
    return { on: true, address: miner };
  }

  faucet(address: unknown) {
    const to = this.requireAddress(address);
    const now = this.now();
    const previous = this.lastFaucet.get(to) ?? 0;
    const wait = this.coin.faucetCooldownMs - (now - previous);
    if (previous && wait > 0) {
      throw new HttpError(429, `Faucet is cooling down. Try again in ${Math.ceil(wait / 1000)}s`, {
        retryAfterMs: wait,
      });
    }
    const drip = num(this.coin.faucetDripMicros, 'Faucet drip');
    if (this.available(this.coin.faucet.address) < BigInt(drip)) {
      throw new HttpError(400, 'Faucet balance is too low');
    }
    const tx = signTransfer(
      {
        type: 'transfer',
        from: this.coin.faucet.address,
        to,
        amount: drip,
        nonce: this.nonceOf(this.coin.faucet.address),
        timestamp: now,
        publicKey: this.coin.faucet.publicKey,
      },
      this.coin.faucet.privateKey,
    );
    this.mempool.push(tx);
    const block = this.mine(this.coin.faucet.address);
    this.lastFaucet.set(to, now);
    return { tx, block, balance: num(this.balanceOf(to)) };
  }

  private nftView(nft: Nft) {
    return { ...nft, listed: this.activeListingFor(nft.id) !== null };
  }

  nfts() {
    return { nfts: [...this.nftRecords.values()].map((nft) => this.nftView(nft)) };
  }

  nft(id: string) {
    const nft = this.nftRecords.get(id);
    if (!nft) throw new HttpError(404, 'NFT not found');
    return this.nftView(nft);
  }

  mintNft(body: { name?: unknown; description?: unknown; imageUrl?: unknown; privateKey?: unknown }) {
    const account = this.account(body.privateKey);
    const nft: Nft = {
      id: String(++this.nftSeq),
      creator: account.address,
      owner: account.address,
      name: cleanName(body.name, 'Name'),
      description: cleanDescription(body.description),
      imageUrl: cleanImage(body.imageUrl),
      shareSupply: 0,
    };
    this.nftRecords.set(nft.id, nft);
    return this.nftView(nft);
  }

  private marketView(id: string, address?: string) {
    const book = this.markets.get(id);
    const shareBalance = address && isAddress(address) ? num(this.sharesOf(id, address)) : 0;
    if (!book) {
      return {
        issued: false,
        coinReserve: 0,
        shareReserve: 0,
        spotPriceMicros: 0,
        openingPriceMicros: 0,
        openedAt: null as number | null,
        trades: [] as Trade[],
        shareBalance,
      };
    }
    const price = this.spotPrice(book);
    return {
      issued: true,
      coinReserve: num(book.coinReserve),
      shareReserve: num(book.shareReserve),
      spotPriceMicros: num(price),
      openingPriceMicros: num(book.openingPriceMicros),
      openedAt: book.openedAt,
      trades: book.trades,
      shareBalance,
    };
  }

  market(id: string, address?: string) {
    if (!this.nftRecords.has(id)) throw new HttpError(404, 'NFT not found');
    return this.marketView(id, address);
  }

  issueShares(id: string, body: { supply?: unknown; privateKey?: unknown }) {
    const nft = this.nftRecords.get(id);
    if (!nft) throw new HttpError(404, 'NFT not found');
    const account = this.account(body.privateKey);
    if (account.address !== nft.creator) throw new HttpError(403, 'Only the creator can issue shares');
    if (this.markets.has(id)) throw new HttpError(400, 'Shares are already issued for this NFT');
    const supply = asPositiveInt(body.supply, 'supply');
    if (supply > MAX_SUPPLY) throw new HttpError(400, 'Share supply is too large');
    const virtual = this.coin.virtualLiquidityMicros;
    if (virtual * supply > SAFE) throw new HttpError(400, 'Share supply is too large for this coin scale');
    const opened = openMarket(supply, virtual, this.now());
    this.markets.set(id, { ...opened, trades: [] });
    nft.shareSupply = num(supply);
    return this.marketView(id, account.address);
  }

  buyShares(id: string, body: { coinMicros?: unknown; privateKey?: unknown }) {
    const nft = this.nftRecords.get(id);
    if (!nft) throw new HttpError(404, 'NFT not found');
    const book = this.markets.get(id);
    if (!book) throw new HttpError(400, 'Shares are not issued for this NFT');
    const account = this.account(body.privateKey);
    this.assertNoPending(account.address);
    const spend = asPositiveInt(body.coinMicros, 'coinMicros');
    if (this.available(account.address) < spend) throw new HttpError(400, 'Balance is too low');
    const quote = quoteBuy(book, spend);
    const priceBeforeK = book.k;
    this.addBalance(account.address, -spend);
    this.addBalance(poolAddress(id), spend);
    book.coinReserve = quote.coinReserve;
    book.shareReserve = quote.shareReserve;
    if (book.k !== priceBeforeK) throw new Error('Pricing constant changed');
    this.addShares(id, account.address, quote.sharesOut);
    const price = this.spotPrice(book);
    book.trades.push({
      nftId: id,
      side: 'buy',
      address: account.address,
      coinMicros: num(spend),
      shares: num(quote.sharesOut),
      priceMicros: num(price),
      timestamp: this.now(),
    });
    return { ...this.marketView(id, account.address), sharesOut: num(quote.sharesOut) };
  }

  sellShares(id: string, body: { shares?: unknown; privateKey?: unknown }) {
    const nft = this.nftRecords.get(id);
    if (!nft) throw new HttpError(404, 'NFT not found');
    const book = this.markets.get(id);
    if (!book) throw new HttpError(400, 'Shares are not issued for this NFT');
    const account = this.account(body.privateKey);
    const shares = asPositiveInt(body.shares, 'shares');
    if (this.sharesOf(id, account.address) < shares) {
      throw new HttpError(400, 'You cannot sell shares you do not hold');
    }
    const quote = quoteSell(book, shares);
    const pool = poolAddress(id);
    if (this.balanceOf(pool) < quote.coinsOut) throw new HttpError(400, 'The share reserve cannot pay that sale');
    const priceBeforeK = book.k;
    this.addShares(id, account.address, -shares);
    this.addBalance(pool, -quote.coinsOut);
    this.addBalance(account.address, quote.coinsOut);
    book.coinReserve = quote.coinReserve;
    book.shareReserve = quote.shareReserve;
    if (book.k !== priceBeforeK) throw new Error('Pricing constant changed');
    const price = this.spotPrice(book);
    book.trades.push({
      nftId: id,
      side: 'sell',
      address: account.address,
      coinMicros: num(quote.coinsOut),
      shares: num(shares),
      priceMicros: num(price),
      timestamp: this.now(),
    });
    return { ...this.marketView(id, account.address), coinsOut: num(quote.coinsOut) };
  }

  private shopView(shop: Shop) {
    return {
      ...shop,
      listings: shop.listings.map((listing) => {
        const nft = this.nftRecords.get(listing.nftId);
        return {
          ...listing,
          nft: nft
            ? { id: nft.id, name: nft.name, imageUrl: nft.imageUrl, owner: nft.owner }
            : null,
        };
      }),
    };
  }

  shops() {
    return { shops: [...this.shopRecords.values()].map((shop) => this.shopView(shop)) };
  }

  shop(id: string) {
    const shop = this.shopRecords.get(id);
    if (!shop) throw new HttpError(404, 'Shop not found');
    return this.shopView(shop);
  }

  createShop(body: { name?: unknown; description?: unknown; privateKey?: unknown }) {
    const account = this.account(body.privateKey);
    const shop: Shop = {
      id: String(++this.shopSeq),
      name: cleanName(body.name, 'Name'),
      description: cleanDescription(body.description),
      owner: account.address,
      listings: [],
    };
    this.shopRecords.set(shop.id, shop);
    return this.shopView(shop);
  }

  private activeListingFor(nftId: string): Listing | null {
    for (const listing of this.listings.values()) {
      if (listing.nftId === nftId && listing.active) return listing;
    }
    return null;
  }

  listNft(shopId: string, body: { nftId?: unknown; priceMicros?: unknown; privateKey?: unknown }) {
    const shop = this.shopRecords.get(shopId);
    if (!shop) throw new HttpError(404, 'Shop not found');
    const account = this.account(body.privateKey);
    if (typeof body.nftId !== 'string') throw new HttpError(400, 'nftId is required');
    const nft = this.nftRecords.get(body.nftId);
    if (!nft) throw new HttpError(404, 'NFT not found');
    if (nft.owner !== account.address) throw new HttpError(403, 'Only the holder can list this NFT');
    if (this.activeListingFor(nft.id)) throw new HttpError(400, 'This NFT already has a listing');
    const price = asPositiveInt(body.priceMicros, 'priceMicros');
    const listing: Listing = {
      id: String(++this.listingSeq),
      shopId: shop.id,
      nftId: nft.id,
      priceMicros: num(price),
      seller: account.address,
      active: true,
    };
    shop.listings.push(listing);
    this.listings.set(listing.id, listing);
    return this.shopView(shop);
  }

  buyListing(listingId: string, body: { privateKey?: unknown }) {
    const listing = this.listings.get(listingId);
    if (!listing || !listing.active) throw new HttpError(404, 'Listing not found');
    const nft = this.nftRecords.get(listing.nftId);
    const shop = this.shopRecords.get(listing.shopId);
    if (!nft || !shop) throw new HttpError(404, 'Listing not found');
    const buyer = this.account(body.privateKey);
    if (buyer.address === listing.seller) throw new HttpError(400, 'You already hold this NFT');
    if (nft.owner !== listing.seller) throw new HttpError(400, 'The listing holder no longer has this NFT');
    this.assertNoPending(buyer.address);
    const price = BigInt(listing.priceMicros);
    if (this.available(buyer.address) < price) throw new HttpError(400, 'Balance is too low');
    const tx = signTransfer(
      {
        type: 'transfer',
        from: buyer.address,
        to: listing.seller,
        amount: listing.priceMicros,
        nonce: this.nonceOf(buyer.address),
        timestamp: this.now(),
        publicKey: buyer.publicKey,
      },
      buyer.privateKey,
    );
    this.mempool.push(tx);
    const block = this.mine(this.coin.faucet.address);
    listing.active = false;
    nft.owner = buyer.address;
    return {
      shop: this.shopView(shop),
      nft: this.nftView(nft),
      tx,
      blockIndex: block.index,
      buyerBalance: num(this.balanceOf(buyer.address)),
    };
  }
}

