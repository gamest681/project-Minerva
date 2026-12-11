import { quoteBuy, quoteSell, spotPrice } from "./amm.js";
import { SharesError } from "./errors.js";
import type {
  Action,
  BuyAction,
  IssueSharesAction,
  Market,
  MintNftAction,
  SellAction,
  SharesState,
  Trade,
} from "./types.js";

/** Apply one mint, issue, buy, or sell. Does not mutate `state`. */
export function apply(state: SharesState, action: Action): SharesState {
  if (action === null || typeof action !== "object" || typeof action.type !== "string") {
    throw new SharesError("invalid_action", "unknown action");
  }
  switch (action.type) {
    case "mint_nft":
      return mintNft(state, action);
    case "issue_shares":
      return issueShares(state, action);
    case "buy":
      return buyShares(state, action);
    case "sell":
      return sellShares(state, action);
    default: {
      const unknown: never = action;
      throw new SharesError("invalid_action", `unknown action ${String(unknown)}`);
    }
  }
}

function mintNft(state: SharesState, action: MintNftAction): SharesState {
  const creator = requireAddress(action.creator);
  const name = requireText(action.name, "name");
  const description = requireOptionalText(action.description, "description");
  const imageUrl = requireOptionalText(action.imageUrl, "imageUrl");
  let nextNftNonce = state.nextNftNonce;
  let id: string;
  if (action.id === undefined) {
    do {
      id = `nft-${nextNftNonce}`;
      nextNftNonce += 1;
    } while (state.nfts[id]);
  } else {
    id = requireText(action.id, "id");
    if (state.nfts[id]) {
      throw new SharesError("duplicate_nft", "nft id already exists");
    }
  }
  if (state.nfts[id]) {
    throw new SharesError("duplicate_nft", "nft id already exists");
  }
  return {
    ...state,
    nextNftNonce,
    nfts: {
      ...state.nfts,
      [id]: { id, creator, name, description, imageUrl, shareSupply: 0n },
    },
  };
}

function issueShares(state: SharesState, action: IssueSharesAction): SharesState {
  const creator = requireAddress(action.creator);
  const nftId = requireText(action.nftId, "nft id");
  const nft = state.nfts[nftId];
  if (!nft) {
    throw new SharesError("unknown_nft", "unknown nft");
  }
  if (creator !== nft.creator) {
    throw new SharesError("not_creator", "only the creator can issue shares");
  }
  if (state.markets[nftId] !== undefined || nft.shareSupply !== 0n) {
    throw new SharesError("already_issued", "shares can only be issued once");
  }
  if (typeof action.supply !== "bigint" || action.supply <= 0n) {
    throw new SharesError("invalid_amount", "supply must be a positive integer");
  }
  const coinReserve = state.config.virtualReserveMicros;
  if (coinReserve <= 0n) {
    throw new SharesError("invalid_config", "virtual coin reserve must be a positive integer");
  }
  const market: Market = {
    nftId,
    totalSupply: action.supply,
    shareReserve: action.supply,
    coinReserve,
    k: coinReserve * action.supply,
  };
  return {
    ...state,
    nfts: {
      ...state.nfts,
      [nftId]: { ...nft, shareSupply: action.supply },
    },
    markets: { ...state.markets, [nftId]: market },
  };
}

function buyShares(state: SharesState, action: BuyAction): SharesState {
  const address = requireAddress(action.address);
  const nftId = requireText(action.nftId, "nft id");
  const timestamp = requireTimestamp(action.timestamp);
  if (typeof action.coinMicros !== "bigint") {
    throw new SharesError("invalid_amount", "coin amount must be an integer");
  }
  const market = state.markets[nftId];
  if (!market) {
    throw new SharesError("not_issued", "shares have not been issued");
  }
  const balance = state.coinBalances[address] ?? 0n;
  if (balance < action.coinMicros) {
    throw new SharesError("insufficient_coins", "insufficient coin balance");
  }
  const fill = quoteBuy(market, action.coinMicros);
  const trade: Trade = {
    nftId,
    side: "buy",
    address,
    coinMicros: fill.coinMicros,
    shares: fill.sharesOut,
    priceMicros: spotPrice(fill.coinReserve, fill.shareReserve),
    timestamp,
  };
  const held = state.shareBalances[address]?.[nftId] ?? 0n;
  return {
    ...state,
    markets: {
      ...state.markets,
      [nftId]: {
        nftId,
        totalSupply: market.totalSupply,
        coinReserve: fill.coinReserve,
        shareReserve: fill.shareReserve,
        k: fill.k,
      },
    },
    coinBalances: { ...state.coinBalances, [address]: balance - action.coinMicros },
    shareBalances: {
      ...state.shareBalances,
      [address]: { ...(state.shareBalances[address] ?? {}), [nftId]: held + fill.sharesOut },
    },
    trades: [...state.trades, trade],
  };
}

function sellShares(state: SharesState, action: SellAction): SharesState {
  const address = requireAddress(action.address);
  const nftId = requireText(action.nftId, "nft id");
  const timestamp = requireTimestamp(action.timestamp);
  if (typeof action.shares !== "bigint" || action.shares <= 0n) {
    throw new SharesError("invalid_amount", "share amount must be a positive integer");
  }
  const market = state.markets[nftId];
  if (!market) {
    throw new SharesError("not_issued", "shares have not been issued");
  }
  const held = state.shareBalances[address]?.[nftId] ?? 0n;
  if (held < action.shares) {
    throw new SharesError("insufficient_shares", "cannot sell shares you do not hold");
  }
  const fill = quoteSell(market, action.shares);
  const trade: Trade = {
    nftId,
    side: "sell",
    address,
    coinMicros: fill.coinMicros,
    shares: fill.shares,
    priceMicros: spotPrice(fill.coinReserve, fill.shareReserve),
    timestamp,
  };
  const nextHeld = held - action.shares;
  const addressShares = { ...(state.shareBalances[address] ?? {}) };
  if (nextHeld === 0n) delete addressShares[nftId];
  else addressShares[nftId] = nextHeld;
  return {
    ...state,
    markets: {
      ...state.markets,
      [nftId]: {
        nftId,
        totalSupply: market.totalSupply,
        coinReserve: fill.coinReserve,
        shareReserve: fill.shareReserve,
        k: fill.k,
      },
    },
    coinBalances: { ...state.coinBalances, [address]: (state.coinBalances[address] ?? 0n) + fill.coinMicros },
    shareBalances: { ...state.shareBalances, [address]: addressShares },
    trades: [...state.trades, trade],
  };
}

function requireAddress(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new SharesError("invalid_action", "address is required");
  }
  return value;
}

function requireText(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new SharesError("invalid_action", `${label} is required`);
  }
  return value;
}

function requireOptionalText(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new SharesError("invalid_action", `${label} must be a string`);
  }
  return value;
}

function requireTimestamp(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new SharesError("invalid_action", "timestamp must be a non-negative integer");
  }
  return value;
}
