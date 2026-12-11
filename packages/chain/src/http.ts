import http from "node:http";
import type { AddressInfo } from "node:net";
import { ActionError } from "./actions.js";
import type { Block } from "./block.js";
import type { AddTxResult } from "./chain.js";
import { blockRewardMicros, faucetDripMicros, publicCoin, virtualReserveMicros, type CoinConfig } from "./config.js";
import type { PeerInfo } from "./p2p.js";
import type { Tx } from "./tx.js";
import type { MarketView, NftView, ShopView } from "./world.js";

export type NodeApi = {
  config: CoinConfig;
  height: () => number;
  tipHash: () => string;
  blocks: () => Block[];
  blockByHash: (hash: string) => Block | undefined;
  mempool: () => Tx[];
  balance: (address: string) => number;
  nonce: (address: string) => number;
  txs: () => { txs: Tx[] };
  txById: (id: string) => { tx: Tx; confirmed: boolean; blockHash?: string; blockIndex?: number } | undefined;
  addressInfo: (address: string) => { address: string; balance: number; nonce: number; txs: Tx[]; pending: Tx[] };
  nfts: () => { nfts: NftView[] };
  nft: (id: string) => NftView | undefined;
  market: (id: string, address?: string) => MarketView | undefined;
  shops: () => { shops: ShopView[] };
  shop: (id: string) => ShopView | undefined;
  faucet: (body: unknown) => Promise<{ ok: true; id: string }>;
  mintNft: (body: unknown) => Promise<NftView>;
  issueShares: (id: string, body: unknown) => Promise<MarketView>;
  buyShares: (id: string, body: unknown) => Promise<MarketView & { sharesOut: number }>;
  sellShares: (id: string, body: unknown) => Promise<MarketView & { coinsOut: number }>;
  createShop: (body: unknown) => Promise<ShopView>;
  listNft: (shopId: string, body: unknown) => Promise<ShopView>;
  buyListing: (listingId: string, body: unknown) => Promise<{ shop: ShopView }>;
  peers: () => PeerInfo[];
  peerCount: () => number;
  faucetAddress: () => string;
  mining: () => boolean;
  submitTx: (input: unknown) => AddTxResult;
  mine: (address: string) => Promise<Block>;
  setAutoMine: (address: string, on: boolean) => void;
};

export type HttpServer = {
  port: number;
  stop: () => Promise<void>;
};

function send(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
  });
  res.end(payload);
}

async function postAction(api: NodeApi, pathname: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  const issue = pathname.match(/^\/nfts\/([^/]+)\/shares\/issue$/);
  const buy = pathname.match(/^\/nfts\/([^/]+)\/shares\/buy$/);
  const sell = pathname.match(/^\/nfts\/([^/]+)\/shares\/sell$/);
  const listings = pathname.match(/^\/shops\/([^/]+)\/listings$/);
  const buyList = pathname.match(/^\/listings\/([^/]+)\/buy$/);
  const known =
    pathname === "/faucet" ||
    pathname === "/nft/mint" ||
    pathname === "/shops" ||
    Boolean(issue || buy || sell || listings || buyList);
  if (req.method !== "POST" || !known) return false;
  try {
    const body = await readJson(req);
    if (pathname === "/faucet") {
      send(res, 200, await api.faucet(body));
      return true;
    }
    if (pathname === "/nft/mint") {
      send(res, 200, await api.mintNft(body));
      return true;
    }
    if (pathname === "/shops") {
      send(res, 200, await api.createShop(body));
      return true;
    }
    if (issue) {
      send(res, 200, await api.issueShares(issue[1]!, body));
      return true;
    }
    if (buy) {
      send(res, 200, await api.buyShares(buy[1]!, body));
      return true;
    }
    if (sell) {
      send(res, 200, await api.sellShares(sell[1]!, body));
      return true;
    }
    if (listings) {
      send(res, 200, await api.listNft(listings[1]!, body));
      return true;
    }
    send(res, 200, await api.buyListing(buyList![1]!, body));
    return true;
  } catch (err) {
    const message = err instanceof ActionError || err instanceof Error ? err.message : "request failed";
    send(res, 400, { error: message });
    return true;
  }
}

function readJson(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 2_000_000) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("bad json"));
      }
    });
    req.on("error", reject);
  });
}

export async function startHttp(api: NodeApi, host: string, port: number): Promise<HttpServer> {
  const server = http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type",
      });
      res.end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
    try {
      if (req.method === "GET" && pathname === "/config") {
        send(res, 200, {
          name: api.config.name,
          symbol: api.config.symbol,
          microsPerCoin: api.config.microsPerCoin,
          blockRewardMicros: blockRewardMicros(api.config),
          faucetDripMicros: faucetDripMicros(api.config),
          virtualLiquidityMicros: virtualReserveMicros(api.config),
          faucetCooldownMs: api.config.faucetCooldownMs,
          faucetAddress: api.faucetAddress(),
          network: "minerva-test",
        });
        return;
      }
      if (req.method === "GET" && pathname === "/health") {
        const coin = publicCoin(api.config);
        send(res, 200, {
          ok: true,
          network: "test",
          brand: "Minerva",
          coin,
          height: api.height(),
          tip: api.tipHash(),
          peerCount: api.peerCount(),
          mempool: api.mempool().length,
          mining: api.mining(),
          faucetAddress: api.faucetAddress(),
        });
        return;
      }
      if (req.method === "GET" && pathname === "/chain") {
        const blocks = api.blocks();
        send(res, 200, { height: api.height(), tip: api.tipHash(), blocks });
        return;
      }
      if (req.method === "GET" && pathname === "/mempool") {
        send(res, 200, { txs: api.mempool() });
        return;
      }
      if (req.method === "GET" && pathname === "/peers") {
        send(res, 200, { peers: api.peers() });
        return;
      }
      const blockMatch = pathname.match(/^\/blocks\/([0-9a-fA-F]{64})$/);
      if (req.method === "GET" && blockMatch) {
        const block = api.blockByHash(blockMatch[1]!.toLowerCase());
        if (!block) {
          send(res, 404, { ok: false, error: "not found" });
          return;
        }
        send(res, 200, block);
        return;
      }
      const balanceMatch = pathname.match(/^\/balance\/(liam1[0-9a-fA-F]{40})$/);
      if (req.method === "GET" && balanceMatch) {
        const address = balanceMatch[1]!.toLowerCase();
        send(res, 200, { address, balance: api.balance(address), nonce: api.nonce(address) });
        return;
      }
      const addressMatch = pathname.match(/^\/address\/(liam1[0-9a-fA-F]{40})$/);
      if (req.method === "GET" && addressMatch) {
        send(res, 200, api.addressInfo(addressMatch[1]!.toLowerCase()));
        return;
      }
      if (req.method === "GET" && pathname === "/txs") {
        send(res, 200, api.txs());
        return;
      }
      const txMatch = pathname.match(/^\/tx\/([0-9a-fA-F]{64})$/);
      if (req.method === "GET" && txMatch) {
        const found = api.txById(txMatch[1]!.toLowerCase());
        if (!found) {
          send(res, 404, { error: "Transaction not found" });
          return;
        }
        send(res, 200, found);
        return;
      }
      if (req.method === "GET" && pathname === "/nfts") {
        send(res, 200, api.nfts());
        return;
      }
      const nftMarket = pathname.match(/^\/nfts\/([^/]+)\/market$/);
      if (req.method === "GET" && nftMarket) {
        const market = api.market(nftMarket[1]!, url.searchParams.get("address") ?? undefined);
        if (!market) {
          send(res, 404, { error: "NFT not found" });
          return;
        }
        send(res, 200, market);
        return;
      }
      const nftOne = pathname.match(/^\/nfts\/([^/]+)$/);
      if (req.method === "GET" && nftOne) {
        const nft = api.nft(nftOne[1]!);
        if (!nft) {
          send(res, 404, { error: "NFT not found" });
          return;
        }
        send(res, 200, nft);
        return;
      }
      if (req.method === "GET" && pathname === "/shops") {
        send(res, 200, api.shops());
        return;
      }
      const shopOne = pathname.match(/^\/shops\/([^/]+)$/);
      if (req.method === "GET" && shopOne && !pathname.endsWith("/listings")) {
        const shop = api.shop(shopOne[1]!);
        if (!shop) {
          send(res, 404, { error: "Shop not found" });
          return;
        }
        send(res, 200, shop);
        return;
      }
      if (req.method === "POST" && (pathname === "/tx" || pathname === "/mine" || pathname === "/mine/auto")) {
        const body = (await readJson(req)) as Record<string, unknown>;
        if (pathname === "/tx") {
          const result = api.submitTx(body);
          send(res, result.ok ? 200 : 400, result.ok ? { ok: true, id: result.id, duplicate: Boolean(result.duplicate) } : result);
          return;
        }
        if (pathname === "/mine/auto") {
          if (typeof body.address !== "string" || typeof body.on !== "boolean") {
            send(res, 400, { ok: false, error: "address and on are required" });
            return;
          }
          api.setAutoMine(body.address, body.on);
          send(res, 200, { ok: true, mining: body.on, address: body.address.toLowerCase() });
          return;
        }
        if (typeof body.address !== "string") {
          send(res, 400, { ok: false, error: "address is required" });
          return;
        }
        const block = await api.mine(body.address);
        send(res, 200, { ok: true, block });
        return;
      }
      const acted = await postAction(api, pathname, req, res);
      if (acted) return;
      send(res, 404, { ok: false, error: "not found" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "internal error";
      const status = message === "bad json" || message === "body too large" || message === "bad address" ? 400 : 500;
      send(res, status, { ok: false, error: message });
    }
  });
  server.requestTimeout = 0;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });
  const bound = server.address() as AddressInfo;
  return {
    port: bound.port,
    stop: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
