import { nodeApiUrl } from '@shared/nodes';

export type CoinInfo = {
  name: string;
  symbol: string;
  microsPerCoin: number;
  blockRewardMicros: number;
  faucetDripMicros: number;
  virtualLiquidityMicros: number;
  faucetCooldownMs: number;
  faucetAddress: string;
  network: string;
};

export type Transfer = {
  id: string;
  type?: string;
  from: string;
  to?: string;
  amount?: number;
  nonce: number;
  timestamp: number;
};

export type Block = {
  index: number;
  timestamp: number;
  prevHash: string;
  difficulty: number;
  nonce: number;
  miner: string;
  reward: number;
  txs: Transfer[];
  hash: string;
};

export type Nft = {
  id: string;
  creator: string;
  owner: string;
  name: string;
  description: string;
  imageUrl: string;
  shareSupply: number;
  listed: boolean;
};

export type Trade = {
  nftId: string;
  side: 'buy' | 'sell';
  address: string;
  coinMicros: number;
  shares: number;
  priceMicros: number;
  timestamp: number;
};

export type Market = {
  issued: boolean;
  coinReserve: number;
  shareReserve: number;
  spotPriceMicros: number;
  openingPriceMicros: number;
  openedAt: number | null;
  trades: Trade[];
  shareBalance: number;
};

export type Listing = {
  id: string;
  shopId: string;
  nftId: string;
  priceMicros: number;
  seller: string;
  active: boolean;
  nft: { id: string; name: string; imageUrl: string; owner: string } | null;
};

export type Shop = {
  id: string;
  name: string;
  description: string;
  owner: string;
  listings: Listing[];
};

export type AddressInfo = {
  address: string;
  balance: number;
  nonce: number;
  txs: Transfer[];
  pending: Transfer[];
};

function errorMessage(body: unknown, status: number): string {
  if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' && body.error) {
    return body.error;
  }
  return `Request failed (${status})`;
}

export async function api<T>(port: number, path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${nodeApiUrl(port, import.meta.env.VITE_NODE_BASE)}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new Error(`Node ${port} is not responding`);
  }
  const text = await response.text();
  let body: unknown = {};
  if (text) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = { error: text };
    }
  }
  if (!response.ok) throw new Error(errorMessage(body, response.status));
  return body as T;
}
