import { createActions } from "./actions.js";
import type { Block } from "./block.js";
import { Chain, ChainError, type AddTxResult } from "./chain.js";
import { loadCoinConfig, type CoinConfig } from "./config.js";
import { isAddress } from "./crypto.js";
import { startHttp, type HttpServer } from "./http.js";
import { startP2P } from "./p2p.js";

export type NodeOptions = {
  config?: CoinConfig;
  rpcPort?: number;
  p2pPort?: number;
  peers?: string[];
  dataDir?: string;
  host?: string;
  log?: (message: string) => void;
};

export type RunningNode = {
  rpcPort: number;
  p2pPort: number;
  chain: Chain;
  config: CoinConfig;
  connect: (urls: string[]) => void;
  peerCount: () => number;
  setAutoMine: (address: string, on: boolean) => void;
  stop: () => Promise<void>;
};

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function startNode(options: NodeOptions = {}): Promise<RunningNode> {
  const config = options.config ?? loadCoinConfig();
  const host = options.host ?? "127.0.0.1";
  const chain = Chain.open(config, options.dataDir);
  const log = options.log ?? ((message: string) => console.log(`[minerva ${options.rpcPort ?? "rpc"}] ${message}`));
  const p2p = await startP2P({
    host,
    port: options.p2pPort ?? 4001,
    peers: options.peers ?? [],
    chain,
    log,
  });
  let autoAbort: AbortController | undefined;
  let autoAddress: string | undefined;

  const autoLoop = async (address: string, signal: AbortSignal) => {
    while (!signal.aborted) {
      try {
        const block = await chain.mine(address, signal);
        p2p.broadcastInv();
        log(`mined block ${block.index} ${block.hash}`);
        await delay(0, signal);
      } catch (err) {
        if (signal.aborted) return;
        const message = err instanceof Error ? err.message : "mine failed";
        log(`mine error ${message}`);
        await delay(250, signal);
      }
    }
  };

  let actions: ReturnType<typeof createActions>;
  const api = {
    config,
    height: () => chain.height,
    tipHash: () => chain.tipHash,
    blocks: () => chain.blockList(),
    blockByHash: (hash: string) => chain.blockByHash(hash),
    mempool: () => chain.mempoolTxs(),
    balance: (address: string) => chain.balance(address),
    nonce: (address: string) => chain.nextNonce(address),
    txs: () => ({ txs: chain.confirmedTxs() }),
    txById: (id: string) => chain.findTx(id),
    addressInfo: (address: string) => chain.addressInfo(address),
    nfts: () => ({ nfts: chain.nfts() }),
    nft: (id: string) => chain.nft(id),
    market: (id: string, address?: string) => chain.market(id, address),
    shops: () => ({ shops: chain.shops() }),
    shop: (id: string) => chain.shop(id),
    peers: () => p2p.peers(),
    peerCount: () => p2p.peerCount(),
    faucetAddress: () => chain.faucetAddress(),
    mining: () => Boolean(autoAddress),
    submitTx: (input: unknown): AddTxResult => {
      const result = chain.addTx(input);
      if (result.ok && !result.duplicate) p2p.broadcastTx(result.tx);
      return result;
    },
    mine: async (address: string): Promise<Block> => {
      const block = await chain.mine(address);
      p2p.broadcastInv();
      log(`mined block ${block.index} ${block.hash}`);
      return block;
    },
    faucet: (body: unknown) => actions.faucet(body),
    mintNft: (body: unknown) => actions.mintNft(body),
    issueShares: (id: string, body: unknown) => actions.issueShares(id, body),
    buyShares: (id: string, body: unknown) => actions.buyShares(id, body),
    sellShares: (id: string, body: unknown) => actions.sellShares(id, body),
    createShop: (body: unknown) => actions.createShop(body),
    listNft: (shopId: string, body: unknown) => actions.listNft(shopId, body),
    buyListing: (id: string, body: unknown) => actions.buyListing(id, body),
    setAutoMine: (address: string, on: boolean) => {
      autoAbort?.abort();
      autoAbort = undefined;
      autoAddress = undefined;
      if (!on) return;
      const miner = address.toLowerCase();
      if (!isAddress(miner)) throw new ChainError("bad address");
      const abort = new AbortController();
      autoAbort = abort;
      autoAddress = miner;
      void autoLoop(miner, abort.signal);
    },
  };
  actions = createActions({
    chain,
    config,
    submit: (input) => api.submitTx(input),
    mine: (address) => api.mine(address),
  });

  let http: HttpServer;
  try {
    http = await startHttp(api, host, options.rpcPort ?? 3001);
  } catch (err) {
    await p2p.stop();
    throw err;
  }
  log(`RPC http://${host}:${http.port} P2P ws://${host}:${p2p.port} height ${chain.height} coin ${config.name} (${config.symbol})`);

  return {
    rpcPort: http.port,
    p2pPort: p2p.port,
    chain,
    config,
    connect: (urls: string[]) => p2p.addPeers(urls),
    peerCount: () => p2p.peerCount(),
    setAutoMine: (address: string, on: boolean) => api.setAutoMine(address, on),
    stop: async () => {
      autoAbort?.abort();
      autoAddress = undefined;
      await p2p.stop();
      await http.stop();
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}
