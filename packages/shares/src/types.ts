export interface CoinConfig {
  name: string;
  symbol: string;
  /** Micros in one coin. Protocol default: 1_000_000. */
  microsPerCoin: bigint;
  /** Opening coin reserve for a new share market, in micros. */
  virtualReserveMicros: bigint;
}

export interface Nft {
  id: string;
  creator: string;
  name: string;
  description: string;
  imageUrl: string;
  /** Zero until the creator issues shares. */
  shareSupply: bigint;
}

export interface Market {
  nftId: string;
  totalSupply: bigint;
  shareReserve: bigint;
  coinReserve: bigint;
  /** coinReserve * shareReserve. Never decreases across trades. */
  k: bigint;
}

export type Side = "buy" | "sell";

export interface Trade {
  nftId: string;
  side: Side;
  address: string;
  coinMicros: bigint;
  shares: bigint;
  /** Spot price in coin micros per share after the trade. */
  priceMicros: bigint;
  timestamp: number;
}

export interface SharesState {
  config: CoinConfig;
  nfts: Readonly<Record<string, Nft>>;
  markets: Readonly<Record<string, Market>>;
  trades: readonly Trade[];
  coinBalances: Readonly<Record<string, bigint>>;
  /** address -> nft id -> share balance */
  shareBalances: Readonly<Record<string, Readonly<Record<string, bigint>>>>;
  nextNftNonce: number;
}

export interface MintNftAction {
  type: "mint_nft";
  creator: string;
  name: string;
  description: string;
  imageUrl: string;
  id?: string;
}

export interface IssueSharesAction {
  type: "issue_shares";
  nftId: string;
  creator: string;
  supply: bigint;
}

export interface BuyAction {
  type: "buy";
  nftId: string;
  address: string;
  /** Coin micros added to the reserve (dC). */
  coinMicros: bigint;
  timestamp: number;
}

export interface SellAction {
  type: "sell";
  nftId: string;
  address: string;
  /** Shares added back to the reserve (dS). */
  shares: bigint;
  timestamp: number;
}

export type Action = MintNftAction | IssueSharesAction | BuyAction | SellAction;

export interface Reserve {
  coinReserve: bigint;
  shareReserve: bigint;
  k: bigint;
}

export interface BuyFill {
  coinReserve: bigint;
  shareReserve: bigint;
  k: bigint;
  sharesOut: bigint;
  coinMicros: bigint;
}

export interface SellFill {
  coinReserve: bigint;
  shareReserve: bigint;
  k: bigint;
  shares: bigint;
  coinMicros: bigint;
}
