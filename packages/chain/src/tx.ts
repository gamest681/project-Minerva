import { canonicalJson } from "./canonical.js";
import { addressFromPublicKey, isAddress, isCompressedPublicKey, publicKeyFromPrivate, sha256Digest, sha256Hex, signDigest, verifyDigest } from "./crypto.js";

const TX_KEYS = new Set(["amount", "from", "to", "nonce", "timestamp", "publicKey", "signature", "id"]);

export const MAX_NAME_LENGTH = 60;
export const MAX_DESCRIPTION_LENGTH = 280;
export const MAX_IMAGE_LENGTH = 180_000;
export const MAX_SHARE_SUPPLY = 1_000_000;

const DATA_IMAGE = /^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+=*$/;

/** Empty, http(s), or a compressed image data URL. Returns an error string when the value cannot be stored. */
export function checkImageUrl(value: string): string | null {
  if (value.length > MAX_IMAGE_LENGTH) return "Image URL is too long";
  if (value === "") return null;
  if (DATA_IMAGE.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "Image URL must be an http(s) URL or an image data URL";
    return null;
  } catch {
    return "Image URL must be an http(s) URL or an image data URL";
  }
}

type SignedBase = {
  from: string;
  nonce: number;
  timestamp: number;
  publicKey: string;
  signature: string;
  id: string;
};

export type TransferTx = SignedBase & {
  amount: number;
  to: string;
};

export type MintNftTx = SignedBase & {
  type: "mint_nft";
  name: string;
  description: string;
  imageUrl: string;
};

export type IssueSharesTx = SignedBase & {
  type: "issue_shares";
  nftId: string;
  supply: number;
};

export type BuySharesTx = SignedBase & {
  type: "buy_shares";
  nftId: string;
  coinMicros: number;
};

export type SellSharesTx = SignedBase & {
  type: "sell_shares";
  nftId: string;
  shares: number;
};

export type CreateShopTx = SignedBase & {
  type: "create_shop";
  name: string;
  description: string;
};

export type ListNftTx = SignedBase & {
  type: "list_nft";
  shopId: string;
  nftId: string;
  priceMicros: number;
};

export type BuyListingTx = SignedBase & {
  type: "buy_listing";
  listingId: string;
};

export type Tx = TransferTx | MintNftTx | IssueSharesTx | BuySharesTx | SellSharesTx | CreateShopTx | ListNftTx | BuyListingTx;

export type ActionDraft =
  | { type: "mint_nft"; name: string; description: string; imageUrl: string; nonce: number; timestamp: number }
  | { type: "issue_shares"; nftId: string; supply: number; nonce: number; timestamp: number }
  | { type: "buy_shares"; nftId: string; coinMicros: number; nonce: number; timestamp: number }
  | { type: "sell_shares"; nftId: string; shares: number; nonce: number; timestamp: number }
  | { type: "create_shop"; name: string; description: string; nonce: number; timestamp: number }
  | { type: "list_nft"; shopId: string; nftId: string; priceMicros: number; nonce: number; timestamp: number }
  | { type: "buy_listing"; listingId: string; nonce: number; timestamp: number };

export function isTransfer(tx: Tx): tx is TransferTx {
  return !("type" in tx);
}

export type UnsignedTransfer = {
  amount: number;
  from: string;
  to: string;
  nonce: number;
  timestamp: number;
  publicKey: string;
};

export function unsignedTransfer(tx: UnsignedTransfer): UnsignedTransfer {
  return {
    amount: tx.amount,
    from: tx.from.toLowerCase(),
    to: tx.to.toLowerCase(),
    nonce: tx.nonce,
    timestamp: tx.timestamp,
    publicKey: tx.publicKey.toLowerCase(),
  };
}

export function txId(tx: UnsignedTransfer): string {
  return sha256Hex(canonicalJson(unsignedTransfer(tx)));
}

export function signTransfer(
  privateKeyHex: string,
  input: { to: string; amount: number; nonce: number; timestamp: number },
): TransferTx {
  const publicKey = publicKeyFromPrivate(privateKeyHex);
  const from = addressFromPublicKey(publicKey);
  const body = unsignedTransfer({
    amount: input.amount,
    from,
    to: input.to,
    nonce: input.nonce,
    timestamp: input.timestamp,
    publicKey,
  });
  const digest = sha256Digest(canonicalJson(body));
  const signature = signDigest(privateKeyHex, digest);
  return { ...body, signature, id: txId(body) };
}

export function parseTx(input: unknown): { ok: true; tx: Tx } | { ok: false; error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "bad transaction" };
  }
  const raw = input as Record<string, unknown>;
  if (typeof raw.type === "string") return parseAction(raw);
  return parseTransfer(raw);
}

function parseTransfer(raw: Record<string, unknown>): { ok: true; tx: Tx } | { ok: false; error: string } {
  for (const key of Object.keys(raw)) {
    if (!TX_KEYS.has(key)) return { ok: false, error: "unsupported transaction" };
  }
  if (typeof raw.amount !== "number" || !Number.isSafeInteger(raw.amount) || raw.amount <= 0) {
    return { ok: false, error: "bad amount" };
  }
  if (typeof raw.nonce !== "number" || !Number.isSafeInteger(raw.nonce) || raw.nonce < 0) {
    return { ok: false, error: "bad nonce" };
  }
  if (typeof raw.timestamp !== "number" || !Number.isSafeInteger(raw.timestamp) || raw.timestamp < 0) {
    return { ok: false, error: "bad timestamp" };
  }
  if (typeof raw.from !== "string" || typeof raw.to !== "string") {
    return { ok: false, error: "bad address" };
  }
  if (typeof raw.publicKey !== "string" || typeof raw.signature !== "string") {
    return { ok: false, error: "bad signature" };
  }
  const body = unsignedTransfer({
    amount: raw.amount,
    from: raw.from,
    to: raw.to,
    nonce: raw.nonce,
    timestamp: raw.timestamp,
    publicKey: raw.publicKey,
  });
  if (!isAddress(body.from) || !isAddress(body.to)) return { ok: false, error: "bad address" };
  if (!isCompressedPublicKey(body.publicKey)) return { ok: false, error: "bad public key" };
  let derived = "";
  try {
    derived = addressFromPublicKey(body.publicKey);
  } catch {
    return { ok: false, error: "bad public key" };
  }
  if (derived !== body.from) return { ok: false, error: "public key does not match sender" };
  const digest = sha256Digest(canonicalJson(body));
  const id = txId(body);
  if (raw.id !== undefined) {
    if (typeof raw.id !== "string" || raw.id.toLowerCase() !== id) {
      return { ok: false, error: "tx hash mismatch" };
    }
  }
  const signature = raw.signature.toLowerCase();
  if (!verifyDigest(body.publicKey, digest, signature)) {
    return { ok: false, error: "bad signature" };
  }
  return { ok: true, tx: { ...body, signature, id } };
}

const ACTION_FIELDS: Record<string, readonly string[]> = {
  mint_nft: ["type", "from", "nonce", "timestamp", "publicKey", "name", "description", "imageUrl"],
  issue_shares: ["type", "from", "nonce", "timestamp", "publicKey", "nftId", "supply"],
  buy_shares: ["type", "from", "nonce", "timestamp", "publicKey", "nftId", "coinMicros"],
  sell_shares: ["type", "from", "nonce", "timestamp", "publicKey", "nftId", "shares"],
  create_shop: ["type", "from", "nonce", "timestamp", "publicKey", "name", "description"],
  list_nft: ["type", "from", "nonce", "timestamp", "publicKey", "shopId", "nftId", "priceMicros"],
  buy_listing: ["type", "from", "nonce", "timestamp", "publicKey", "listingId"],
};

function validImageUrl(value: string): boolean {
  return checkImageUrl(value) === null;
}

function textField(value: unknown, max: number, emptyOk: boolean): string | null {
  if (typeof value !== "string" || value !== value.trim() || value.length > max) return null;
  if (!emptyOk && value.length === 0) return null;
  return value;
}

function positiveInt(value: unknown, max = Number.MAX_SAFE_INTEGER): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0 || value > max) return null;
  return value;
}

function idField(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.toLowerCase();
  if (!/^[a-z0-9-]{1,80}$/.test(id)) return null;
  return id;
}

export function signAction(privateKeyHex: string, draft: ActionDraft): Tx {
  const publicKey = publicKeyFromPrivate(privateKeyHex);
  const from = addressFromPublicKey(publicKey);
  const common = { from, nonce: draft.nonce, timestamp: draft.timestamp, publicKey };
  let body: Record<string, unknown>;
  switch (draft.type) {
    case "mint_nft":
      body = { ...common, type: draft.type, name: draft.name, description: draft.description, imageUrl: draft.imageUrl };
      break;
    case "issue_shares":
      body = { ...common, type: draft.type, nftId: draft.nftId.toLowerCase(), supply: draft.supply };
      break;
    case "buy_shares":
      body = { ...common, type: draft.type, nftId: draft.nftId.toLowerCase(), coinMicros: draft.coinMicros };
      break;
    case "sell_shares":
      body = { ...common, type: draft.type, nftId: draft.nftId.toLowerCase(), shares: draft.shares };
      break;
    case "create_shop":
      body = { ...common, type: draft.type, name: draft.name, description: draft.description };
      break;
    case "list_nft":
      body = {
        ...common,
        type: draft.type,
        shopId: draft.shopId.toLowerCase(),
        nftId: draft.nftId.toLowerCase(),
        priceMicros: draft.priceMicros,
      };
      break;
    case "buy_listing":
      body = { ...common, type: draft.type, listingId: draft.listingId.toLowerCase() };
      break;
    default: {
      const neverDraft: never = draft;
      throw new Error(`unsupported transaction ${String(neverDraft)}`);
    }
  }
  const digest = sha256Digest(canonicalJson(body));
  const signature = signDigest(privateKeyHex, digest);
  const id = sha256Hex(canonicalJson(body));
  return { ...body, signature, id } as Tx;
}

function parseAction(raw: Record<string, unknown>): { ok: true; tx: Tx } | { ok: false; error: string } {
  if (typeof raw.type !== "string" || !ACTION_FIELDS[raw.type]) return { ok: false, error: "unsupported transaction" };
  const fields = ACTION_FIELDS[raw.type]!;
  const allowed = new Set([...fields, "signature", "id"]);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) return { ok: false, error: "unsupported transaction" };
  }
  if (typeof raw.nonce !== "number" || !Number.isSafeInteger(raw.nonce) || raw.nonce < 0) {
    return { ok: false, error: "bad nonce" };
  }
  if (typeof raw.timestamp !== "number" || !Number.isSafeInteger(raw.timestamp) || raw.timestamp < 0) {
    return { ok: false, error: "bad timestamp" };
  }
  if (typeof raw.from !== "string" || typeof raw.publicKey !== "string" || typeof raw.signature !== "string") {
    return { ok: false, error: "bad signature" };
  }
  const from = raw.from.toLowerCase();
  const publicKey = raw.publicKey.toLowerCase();
  if (!isAddress(from)) return { ok: false, error: "bad address" };
  if (!isCompressedPublicKey(publicKey)) return { ok: false, error: "bad public key" };
  let derived = "";
  try {
    derived = addressFromPublicKey(publicKey);
  } catch {
    return { ok: false, error: "bad public key" };
  }
  if (derived !== from) return { ok: false, error: "public key does not match sender" };

  const body: Record<string, unknown> = {
    type: raw.type,
    from,
    nonce: raw.nonce,
    timestamp: raw.timestamp,
    publicKey,
  };
  if (raw.type === "mint_nft" || raw.type === "create_shop") {
    const name = textField(raw.name, MAX_NAME_LENGTH, false);
    const description = textField(raw.description, MAX_DESCRIPTION_LENGTH, true);
    if (name === null) return { ok: false, error: "bad name" };
    if (description === null) return { ok: false, error: "bad description" };
    body.name = name;
    body.description = description;
    if (raw.type === "mint_nft") {
      if (typeof raw.imageUrl !== "string" || !validImageUrl(raw.imageUrl)) return { ok: false, error: "bad image" };
      body.imageUrl = raw.imageUrl;
    }
  } else if (raw.type === "issue_shares" || raw.type === "buy_shares" || raw.type === "sell_shares") {
    const nftId = idField(raw.nftId);
    if (!nftId) return { ok: false, error: "bad nft" };
    body.nftId = nftId;
    if (raw.type === "issue_shares") {
      const supply = positiveInt(raw.supply, MAX_SHARE_SUPPLY);
      if (supply === null) return { ok: false, error: "bad supply" };
      body.supply = supply;
    } else if (raw.type === "buy_shares") {
      const coinMicros = positiveInt(raw.coinMicros);
      if (coinMicros === null) return { ok: false, error: "bad amount" };
      body.coinMicros = coinMicros;
    } else {
      const shares = positiveInt(raw.shares, MAX_SHARE_SUPPLY);
      if (shares === null) return { ok: false, error: "bad amount" };
      body.shares = shares;
    }
  } else if (raw.type === "list_nft") {
    const shopId = idField(raw.shopId);
    const nftId = idField(raw.nftId);
    const priceMicros = positiveInt(raw.priceMicros);
    if (!shopId || !nftId) return { ok: false, error: "bad nft" };
    if (priceMicros === null) return { ok: false, error: "bad amount" };
    body.shopId = shopId;
    body.nftId = nftId;
    body.priceMicros = priceMicros;
  } else if (raw.type === "buy_listing") {
    const listingId = idField(raw.listingId);
    if (!listingId) return { ok: false, error: "bad listing" };
    body.listingId = listingId;
  } else {
    return { ok: false, error: "unsupported transaction" };
  }

  const digest = sha256Digest(canonicalJson(body));
  const id = sha256Hex(canonicalJson(body));
  if (raw.id !== undefined && (typeof raw.id !== "string" || raw.id.toLowerCase() !== id)) {
    return { ok: false, error: "tx hash mismatch" };
  }
  const signature = raw.signature.toLowerCase();
  if (!verifyDigest(publicKey, digest, signature)) return { ok: false, error: "bad signature" };
  return { ok: true, tx: { ...body, signature, id } as Tx };
}
