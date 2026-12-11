import type { Block } from "./block.js";
import type { Chain } from "./chain.js";
import { faucetDripMicros, type CoinConfig } from "./config.js";
import { addressFromPublicKey, publicKeyFromPrivate } from "./crypto.js";
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_IMAGE_LENGTH,
  MAX_NAME_LENGTH,
  MAX_SHARE_SUPPLY,
  signAction,
  signTransfer,
  type Tx,
} from "./tx.js";
import type { MarketView, NftView, ShopView } from "./world.js";

type Add = (input: unknown) => { ok: true; id: string; tx: Tx; duplicate?: boolean } | { ok: false; error: string };

export class ActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActionError";
  }
}

export type ActionApi = {
  faucet: (body: unknown) => Promise<{ ok: true; id: string }>;
  mintNft: (body: unknown) => Promise<NftView>;
  issueShares: (id: string, body: unknown) => Promise<MarketView>;
  buyShares: (id: string, body: unknown) => Promise<MarketView & { sharesOut: number }>;
  sellShares: (id: string, body: unknown) => Promise<MarketView & { coinsOut: number }>;
  createShop: (body: unknown) => Promise<ShopView>;
  listNft: (shopId: string, body: unknown) => Promise<ShopView>;
  buyListing: (listingId: string, body: unknown) => Promise<{ shop: ShopView }>;
};

function record(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return {};
  return body as Record<string, unknown>;
}

function signer(privateKey: unknown): string {
  if (typeof privateKey !== "string" || privateKey.trim() === "") throw new ActionError("privateKey is required");
  try {
    publicKeyFromPrivate(privateKey);
  } catch {
    throw new ActionError("bad private key");
  }
  return privateKey.trim();
}

function cleanName(value: unknown, label: string): string {
  if (typeof value !== "string") throw new ActionError(`${label} is required`);
  const name = value.trim();
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    throw new ActionError(`${label} must be 1-${MAX_NAME_LENGTH} characters`);
  }
  return name;
}

function cleanDescription(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.trim().length > MAX_DESCRIPTION_LENGTH) {
    throw new ActionError(`Description must be at most ${MAX_DESCRIPTION_LENGTH} characters`);
  }
  return value.trim();
}

function cleanImage(value: unknown): string {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || value.length > MAX_IMAGE_LENGTH) throw new ActionError("Image URL is too long");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ActionError("Image URL must be an http(s) URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new ActionError("Image URL must be an http(s) URL");
  return value;
}

function positive(value: unknown, label: string, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value === "string" && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > max) throw new ActionError(`${label} must be a positive integer`);
    return parsed;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0 || value > max) {
    throw new ActionError(`${label} must be a positive integer`);
  }
  return value;
}

export function createActions(deps: {
  chain: Chain;
  config: CoinConfig;
  submit: Add;
  mine: (address: string) => Promise<Block>;
  now?: () => number;
}): ActionApi {
  const now = deps.now ?? (() => Date.now());

  async function submitAndMine(tx: Tx): Promise<void> {
    const added = deps.submit(tx);
    if (!added.ok) throw new ActionError(added.error);
    await deps.mine(deps.chain.faucetAddress());
  }

  return {
    async faucet(body) {
      const input = record(body);
      if (typeof input.address !== "string") throw new ActionError("address is required");
      const address = input.address.toLowerCase();
      const clock = now();
      if (deps.chain.faucetBlocked(address, clock)) {
        const seconds = Math.round(deps.config.faucetCooldownMs / 1000);
        throw new ActionError(`This address already requested test coins. Mine a block if the drip is still waiting, or wait ${seconds} seconds.`);
      }
      const tx = signTransfer(deps.config.faucetPrivateKey, {
        to: address,
        amount: faucetDripMicros(deps.config),
        nonce: deps.chain.nextNonce(deps.chain.faucetAddress()),
        timestamp: clock,
      });
      const added = deps.submit(tx);
      if (!added.ok) throw new ActionError(added.error);
      return { ok: true, id: tx.id };
    },

    async mintNft(body) {
      const input = record(body);
      const key = signer(input.privateKey);
      const from = addressFromPublicKey(publicKeyFromPrivate(key));
      const tx = signAction(key, {
        type: "mint_nft",
        name: cleanName(input.name, "Name"),
        description: cleanDescription(input.description),
        imageUrl: cleanImage(input.imageUrl),
        nonce: deps.chain.nextNonce(from),
        timestamp: now(),
      });
      await submitAndMine(tx);
      const found = deps.chain.nft(`nft-${tx.id.slice(0, 16)}`);
      if (!found) throw new ActionError("mint failed");
      return found;
    },

    async issueShares(id, body) {
      const input = record(body);
      const key = signer(input.privateKey);
      const from = addressFromPublicKey(publicKeyFromPrivate(key));
      const tx = signAction(key, {
        type: "issue_shares",
        nftId: id,
        supply: positive(input.supply, "supply", MAX_SHARE_SUPPLY),
        nonce: deps.chain.nextNonce(from),
        timestamp: now(),
      });
      await submitAndMine(tx);
      const market = deps.chain.market(id.toLowerCase(), from);
      if (!market) throw new ActionError("NFT not found");
      return market;
    },

    async buyShares(id, body) {
      const input = record(body);
      const key = signer(input.privateKey);
      const from = addressFromPublicKey(publicKeyFromPrivate(key));
      const tx = signAction(key, {
        type: "buy_shares",
        nftId: id,
        coinMicros: positive(input.coinMicros, "coinMicros"),
        nonce: deps.chain.nextNonce(from),
        timestamp: now(),
      });
      await submitAndMine(tx);
      const market = deps.chain.market(id.toLowerCase(), from);
      if (!market) throw new ActionError("NFT not found");
      const trade = [...market.trades].reverse().find((item) => item.side === "buy" && item.address === from);
      return { ...market, sharesOut: trade?.shares ?? 0 };
    },

    async sellShares(id, body) {
      const input = record(body);
      const key = signer(input.privateKey);
      const from = addressFromPublicKey(publicKeyFromPrivate(key));
      const tx = signAction(key, {
        type: "sell_shares",
        nftId: id,
        shares: positive(input.shares, "shares", MAX_SHARE_SUPPLY),
        nonce: deps.chain.nextNonce(from),
        timestamp: now(),
      });
      await submitAndMine(tx);
      const market = deps.chain.market(id.toLowerCase(), from);
      if (!market) throw new ActionError("NFT not found");
      const trade = [...market.trades].reverse().find((item) => item.side === "sell" && item.address === from);
      return { ...market, coinsOut: trade?.coinMicros ?? 0 };
    },

    async createShop(body) {
      const input = record(body);
      const key = signer(input.privateKey);
      const from = addressFromPublicKey(publicKeyFromPrivate(key));
      const tx = signAction(key, {
        type: "create_shop",
        name: cleanName(input.name, "Name"),
        description: cleanDescription(input.description),
        nonce: deps.chain.nextNonce(from),
        timestamp: now(),
      });
      await submitAndMine(tx);
      const shop = deps.chain.shop(`shop-${tx.id.slice(0, 16)}`);
      if (!shop) throw new ActionError("shop failed");
      return shop;
    },

    async listNft(shopId, body) {
      const input = record(body);
      const key = signer(input.privateKey);
      const from = addressFromPublicKey(publicKeyFromPrivate(key));
      if (typeof input.nftId !== "string" || input.nftId.trim() === "") throw new ActionError("nftId is required");
      const tx = signAction(key, {
        type: "list_nft",
        shopId,
        nftId: input.nftId.trim(),
        priceMicros: positive(input.priceMicros, "priceMicros"),
        nonce: deps.chain.nextNonce(from),
        timestamp: now(),
      });
      await submitAndMine(tx);
      const shop = deps.chain.shop(shopId.toLowerCase());
      if (!shop) throw new ActionError("shop not found");
      return shop;
    },

    async buyListing(listingId, body) {
      const input = record(body);
      const key = signer(input.privateKey);
      const from = addressFromPublicKey(publicKeyFromPrivate(key));
      const tx = signAction(key, {
        type: "buy_listing",
        listingId,
        nonce: deps.chain.nextNonce(from),
        timestamp: now(),
      });
      await submitAndMine(tx);
      const listingShop = deps.chain.shops().find((shop) => shop.listings.some((listing) => listing.id === listingId.toLowerCase()));
      if (!listingShop) throw new ActionError("listing not found");
      return { shop: listingShop };
    },
  };
}
