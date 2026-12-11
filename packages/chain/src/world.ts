import { apply, createState, spotPrice, SharesError, type SharesState } from "minerva-shares";
import { virtualReserveMicros, type CoinConfig } from "./config.js";
import { applyTransfer, balanceOf, cloneLedger, initialLedger, nonceOf, type Ledger } from "./state.js";
import {
  isTransfer,
  type BuyListingTx,
  type BuySharesTx,
  type CreateShopTx,
  type IssueSharesTx,
  type ListNftTx,
  type MintNftTx,
  type SellSharesTx,
  type Tx,
} from "./tx.js";

export type ShopRecord = {
  id: string;
  name: string;
  description: string;
  owner: string;
  listingIds: string[];
};

export type ListingRecord = {
  id: string;
  shopId: string;
  nftId: string;
  priceMicros: number;
  seller: string;
  active: boolean;
};

export type World = {
  ledger: Ledger;
  shares: SharesState;
  shops: Record<string, ShopRecord>;
  listings: Record<string, ListingRecord>;
  owners: Record<string, string>;
  openedAt: Record<string, number>;
};

export type AssetResult = { ok: true; world: World } | { ok: false; error: string };

const SAFE = BigInt(Number.MAX_SAFE_INTEGER);

function fail(error: string): { ok: false; error: string } {
  return { ok: false, error };
}

function fit(value: bigint): number | null {
  if (value < 0n || value > SAFE) return null;
  return Number(value);
}

export function createWorld(config: CoinConfig): World {
  return {
    ledger: initialLedger(config),
    shares: createState({
      fromFile: false,
      config: {
        name: config.name,
        symbol: config.symbol,
        microsPerCoin: BigInt(config.microsPerCoin),
        virtualReserveMicros: BigInt(virtualReserveMicros(config)),
      },
    }),
    shops: {},
    listings: {},
    owners: {},
    openedAt: {},
  };
}

export function objectId(prefix: string, txId: string): string {
  return `${prefix}-${txId.slice(0, 16)}`;
}

function checkNonce(ledger: Ledger, from: string, nonce: number): AssetResult | null {
  const account = ledger.get(from) ?? { balance: 0, nonce: 0 };
  if (nonce !== account.nonce) return fail(nonce < account.nonce ? "double spend" : "bad nonce");
  return null;
}

function bump(ledger: Ledger, address: string, balance?: number): Ledger {
  const next = cloneLedger(ledger);
  const account = next.get(address) ?? { balance: 0, nonce: 0 };
  next.set(address, { balance: balance ?? account.balance, nonce: account.nonce + 1 });
  return next;
}

function sharesError(err: unknown): { ok: false; error: string } {
  if (err instanceof SharesError) return fail(err.message);
  if (err instanceof Error) return fail(err.message);
  return fail("invalid action");
}

function seedCoins(world: World, address: string): SharesState {
  return {
    ...world.shares,
    coinBalances: { ...world.shares.coinBalances, [address]: BigInt(balanceOf(world.ledger, address)) },
  };
}

function tradeFits(state: SharesState, nftId: string, address: string): { ok: false; error: string } | null {
  const market = state.markets[nftId];
  if (!market) return fail("shares have not been issued");
  if (fit(market.coinReserve) === null || fit(market.shareReserve) === null) {
    return fail("amount is too large");
  }
  try {
    if (fit(spotPrice(market.coinReserve, market.shareReserve)) === null) return fail("amount is too large");
  } catch (err) {
    return sharesError(err);
  }
  const held = state.shareBalances[address]?.[nftId] ?? 0n;
  if (fit(held) === null) return fail("amount is too large");
  const coins = state.coinBalances[address] ?? 0n;
  if (fit(coins) === null) return fail("amount is too large");
  return null;
}

function activeListing(world: World, nftId: string): ListingRecord | undefined {
  for (const listing of Object.values(world.listings)) {
    if (listing.nftId === nftId && listing.active) return listing;
  }
  return undefined;
}

function applyMint(world: World, tx: MintNftTx): AssetResult {
  const id = objectId("nft", tx.id);
  let shares: SharesState;
  try {
    shares = apply(world.shares, {
      type: "mint_nft",
      creator: tx.from,
      name: tx.name,
      description: tx.description,
      imageUrl: tx.imageUrl,
      id,
    });
  } catch (err) {
    return sharesError(err);
  }
  return {
    ok: true,
    world: {
      ...world,
      shares,
      owners: { ...world.owners, [id]: tx.from },
      ledger: bump(world.ledger, tx.from),
    },
  };
}

function applyIssue(world: World, tx: IssueSharesTx): AssetResult {
  let shares: SharesState;
  try {
    shares = apply(world.shares, {
      type: "issue_shares",
      nftId: tx.nftId,
      creator: tx.from,
      supply: BigInt(tx.supply),
    });
  } catch (err) {
    return sharesError(err);
  }
  const market = shares.markets[tx.nftId];
  if (!market || fit(market.coinReserve) === null || fit(market.shareReserve) === null) return fail("amount is too large");
  return {
    ok: true,
    world: {
      ...world,
      shares,
      openedAt: { ...world.openedAt, [tx.nftId]: tx.timestamp },
      ledger: bump(world.ledger, tx.from),
    },
  };
}

function applyBuy(world: World, tx: BuySharesTx): AssetResult {
  let shares: SharesState;
  try {
    shares = apply(seedCoins(world, tx.from), {
      type: "buy",
      nftId: tx.nftId,
      address: tx.from,
      coinMicros: BigInt(tx.coinMicros),
      timestamp: tx.timestamp,
    });
  } catch (err) {
    return sharesError(err);
  }
  const tooBig = tradeFits(shares, tx.nftId, tx.from);
  if (tooBig) return tooBig;
  const balance = fit(shares.coinBalances[tx.from] ?? 0n);
  if (balance === null) return fail("amount is too large");
  return { ok: true, world: { ...world, shares, ledger: bump(world.ledger, tx.from, balance) } };
}

function applySell(world: World, tx: SellSharesTx): AssetResult {
  let shares: SharesState;
  try {
    shares = apply(seedCoins(world, tx.from), {
      type: "sell",
      nftId: tx.nftId,
      address: tx.from,
      shares: BigInt(tx.shares),
      timestamp: tx.timestamp,
    });
  } catch (err) {
    return sharesError(err);
  }
  const tooBig = tradeFits(shares, tx.nftId, tx.from);
  if (tooBig) return tooBig;
  const balance = fit(shares.coinBalances[tx.from] ?? 0n);
  if (balance === null) return fail("amount is too large");
  return { ok: true, world: { ...world, shares, ledger: bump(world.ledger, tx.from, balance) } };
}

function applyShop(world: World, tx: CreateShopTx): AssetResult {
  const id = objectId("shop", tx.id);
  if (world.shops[id]) return fail("shop already exists");
  const shop: ShopRecord = { id, name: tx.name, description: tx.description, owner: tx.from, listingIds: [] };
  return {
    ok: true,
    world: { ...world, shops: { ...world.shops, [id]: shop }, ledger: bump(world.ledger, tx.from) },
  };
}

function applyList(world: World, tx: ListNftTx): AssetResult {
  const shop = world.shops[tx.shopId];
  if (!shop) return fail("shop not found");
  const nft = world.shares.nfts[tx.nftId];
  if (!nft) return fail("NFT not found");
  const owner = world.owners[tx.nftId] ?? nft.creator;
  if (owner !== tx.from) return fail("only the holder can list this NFT");
  if (activeListing(world, tx.nftId)) return fail("this NFT already has a listing");
  const id = objectId("list", tx.id);
  const listing: ListingRecord = {
    id,
    shopId: shop.id,
    nftId: tx.nftId,
    priceMicros: tx.priceMicros,
    seller: tx.from,
    active: true,
  };
  return {
    ok: true,
    world: {
      ...world,
      listings: { ...world.listings, [id]: listing },
      shops: { ...world.shops, [shop.id]: { ...shop, listingIds: [...shop.listingIds, id] } },
      ledger: bump(world.ledger, tx.from),
    },
  };
}

function applyBuyListing(world: World, tx: BuyListingTx): AssetResult {
  const listing = world.listings[tx.listingId];
  if (!listing || !listing.active) return fail("listing not found");
  const nft = world.shares.nfts[listing.nftId];
  if (!nft) return fail("NFT not found");
  const owner = world.owners[listing.nftId] ?? nft.creator;
  if (owner !== listing.seller) return fail("the listing holder no longer has this NFT");
  if (tx.from === listing.seller) return fail("you already hold this NFT");
  const buyer = world.ledger.get(tx.from) ?? { balance: 0, nonce: 0 };
  if (listing.priceMicros > buyer.balance) return fail("balance is too low");
  const seller = world.ledger.get(listing.seller) ?? { balance: 0, nonce: 0 };
  const credit = seller.balance + listing.priceMicros;
  if (!Number.isSafeInteger(credit)) return fail("balance overflow");
  const ledger = cloneLedger(world.ledger);
  ledger.set(tx.from, { balance: buyer.balance - listing.priceMicros, nonce: buyer.nonce + 1 });
  ledger.set(listing.seller, { balance: credit, nonce: seller.nonce });
  return {
    ok: true,
    world: {
      ...world,
      ledger,
      owners: { ...world.owners, [listing.nftId]: tx.from },
      listings: { ...world.listings, [listing.id]: { ...listing, active: false } },
    },
  };
}

export function applyTx(world: World, tx: Tx): AssetResult {
  if (isTransfer(tx)) {
    const moved = applyTransfer(world.ledger, tx);
    if (!moved.ok) return moved;
    return { ok: true, world: { ...world, ledger: moved.ledger } };
  }
  const rejected = checkNonce(world.ledger, tx.from, tx.nonce);
  if (rejected) return rejected;
  switch (tx.type) {
    case "mint_nft":
      return applyMint(world, tx);
    case "issue_shares":
      return applyIssue(world, tx);
    case "buy_shares":
      return applyBuy(world, tx);
    case "sell_shares":
      return applySell(world, tx);
    case "create_shop":
      return applyShop(world, tx);
    case "list_nft":
      return applyList(world, tx);
    case "buy_listing":
      return applyBuyListing(world, tx);
    default: {
      const neverTx: never = tx;
      return fail(`unsupported transaction ${String(neverTx)}`);
    }
  }
}

export type NftView = {
  id: string;
  creator: string;
  owner: string;
  name: string;
  description: string;
  imageUrl: string;
  shareSupply: number;
  listed: boolean;
};

export type TradeView = {
  nftId: string;
  side: "buy" | "sell";
  address: string;
  coinMicros: number;
  shares: number;
  priceMicros: number;
  timestamp: number;
};

export type MarketView = {
  issued: boolean;
  coinReserve: number;
  shareReserve: number;
  spotPriceMicros: number;
  openingPriceMicros: number;
  openedAt: number | null;
  trades: TradeView[];
  shareBalance: number;
};

export type ListingView = {
  id: string;
  shopId: string;
  nftId: string;
  priceMicros: number;
  seller: string;
  active: boolean;
  nft: { id: string; name: string; imageUrl: string; owner: string } | null;
};

export type ShopView = {
  id: string;
  name: string;
  description: string;
  owner: string;
  listings: ListingView[];
};

function nftView(world: World, id: string): NftView | undefined {
  const nft = world.shares.nfts[id];
  if (!nft) return undefined;
  const supply = fit(nft.shareSupply);
  return {
    id: nft.id,
    creator: nft.creator,
    owner: world.owners[id] ?? nft.creator,
    name: nft.name,
    description: nft.description,
    imageUrl: nft.imageUrl,
    shareSupply: supply ?? 0,
    listed: Boolean(activeListing(world, id)),
  };
}

export function listNfts(world: World): NftView[] {
  return Object.keys(world.shares.nfts)
    .map((id) => nftView(world, id))
    .filter((nft): nft is NftView => Boolean(nft));
}

export function readNft(world: World, id: string): NftView | undefined {
  return nftView(world, id);
}

export function readMarket(world: World, id: string, address?: string): MarketView | undefined {
  if (!world.shares.nfts[id]) return undefined;
  const market = world.shares.markets[id];
  const shareBalance = address ? fit(world.shares.shareBalances[address]?.[id] ?? 0n) ?? 0 : 0;
  if (!market) {
    return {
      issued: false,
      coinReserve: 0,
      shareReserve: 0,
      spotPriceMicros: 0,
      openingPriceMicros: 0,
      openedAt: null,
      trades: [],
      shareBalance,
    };
  }
  const trades: TradeView[] = world.shares.trades
    .filter((trade) => trade.nftId === id)
    .map((trade) => ({
      nftId: trade.nftId,
      side: trade.side,
      address: trade.address,
      coinMicros: Number(trade.coinMicros),
      shares: Number(trade.shares),
      priceMicros: Number(trade.priceMicros),
      timestamp: trade.timestamp,
    }));
  const spot = Number(spotPrice(market.coinReserve, market.shareReserve));
  const opening = Number(world.shares.config.virtualReserveMicros / market.totalSupply);
  return {
    issued: true,
    coinReserve: Number(market.coinReserve),
    shareReserve: Number(market.shareReserve),
    spotPriceMicros: spot,
    openingPriceMicros: opening,
    openedAt: world.openedAt[id] ?? null,
    trades,
    shareBalance,
  };
}

function listingView(world: World, listing: ListingRecord): ListingView {
  const nft = nftView(world, listing.nftId);
  return {
    id: listing.id,
    shopId: listing.shopId,
    nftId: listing.nftId,
    priceMicros: listing.priceMicros,
    seller: listing.seller,
    active: listing.active,
    nft: nft ? { id: nft.id, name: nft.name, imageUrl: nft.imageUrl, owner: nft.owner } : null,
  };
}

export function shopView(world: World, id: string): ShopView | undefined {
  const shop = world.shops[id];
  if (!shop) return undefined;
  return {
    id: shop.id,
    name: shop.name,
    description: shop.description,
    owner: shop.owner,
    listings: shop.listingIds.flatMap((listingId) => {
      const listing = world.listings[listingId];
      return listing ? [listingView(world, listing)] : [];
    }),
  };
}

export function listShops(world: World): ShopView[] {
  return Object.keys(world.shops)
    .map((id) => shopView(world, id))
    .filter((shop): shop is ShopView => Boolean(shop));
}

export function readNonce(world: World, address: string): number {
  return nonceOf(world.ledger, address);
}
