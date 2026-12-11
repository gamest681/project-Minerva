import { WebSocketServer, WebSocket, type RawData } from "ws";
import type { AddressInfo } from "node:net";
import type { Block } from "./block.js";
import type { Chain } from "./chain.js";
import type { Tx } from "./tx.js";

export type PeerInfo = { url: string; height: number; tip: string };

type Peer = PeerInfo & { socket: WebSocket };

type Message =
  | { type: "hello"; height: number; tip: string }
  | { type: "inv"; height: number; tip: string }
  | { type: "getblocks"; fromHash: string }
  | { type: "blocks"; blocks: Block[] }
  | { type: "tx"; tx: unknown };

export type P2P = {
  port: number;
  broadcastInv: () => void;
  broadcastTx: (tx: Tx) => void;
  addPeers: (urls: string[]) => void;
  peers: () => PeerInfo[];
  peerCount: () => number;
  stop: () => Promise<void>;
};

function textOf(data: RawData): string {
  if (typeof data === "string") return data;
  if (Buffer.isBuffer(data)) return data.toString("utf8");
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.from(data).toString("utf8");
}

function asMessage(value: unknown): Message | null {
  if (!value || typeof value !== "object") return null;
  const record = value as { type?: unknown };
  if (record.type === "hello" || record.type === "inv") {
    const body = value as { height?: unknown; tip?: unknown };
    if (typeof body.height !== "number" || typeof body.tip !== "string") return null;
    return { type: record.type, height: body.height, tip: body.tip };
  }
  if (record.type === "getblocks") {
    const body = value as { fromHash?: unknown };
    if (typeof body.fromHash !== "string") return null;
    return { type: "getblocks", fromHash: body.fromHash };
  }
  if (record.type === "blocks") {
    const body = value as { blocks?: unknown };
    if (!Array.isArray(body.blocks)) return null;
    return { type: "blocks", blocks: body.blocks as Block[] };
  }
  if (record.type === "tx") {
    const body = value as { tx?: unknown };
    return { type: "tx", tx: body.tx };
  }
  return null;
}

export async function startP2P(opts: {
  host: string;
  port: number;
  peers: string[];
  chain: Chain;
  log: (message: string) => void;
}): Promise<P2P> {
  const wss = new WebSocketServer({ host: opts.host, port: opts.port });
  await new Promise<void>((resolve, reject) => {
    wss.once("listening", () => resolve());
    wss.once("error", reject);
  });
  const bound = wss.address() as AddressInfo;
  const sockets: Peer[] = [];
  const urls = [...opts.peers];
  const dialing = new Set<string>();

  const send = (socket: WebSocket, message: Message) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  const broadcast = (message: Message, except?: WebSocket) => {
    for (const peer of sockets) {
      if (peer.socket !== except) send(peer.socket, message);
    }
  };

  const announce = () => {
    broadcast({ type: "inv", height: opts.chain.height, tip: opts.chain.tipHash });
  };

  const requestBlocks = (socket: WebSocket) => {
    send(socket, { type: "getblocks", fromHash: opts.chain.tipHash });
  };

  const onMessage = (socket: WebSocket, data: RawData) => {
    const peer = sockets.find((item) => item.socket === socket);
    let parsed: unknown;
    try {
      parsed = JSON.parse(textOf(data));
    } catch {
      return;
    }
    const message = asMessage(parsed);
    if (!message) return;
    if (message.type === "hello" || message.type === "inv") {
      if (peer) {
        peer.height = message.height;
        peer.tip = message.tip;
      }
      if (message.height > opts.chain.height && message.tip !== opts.chain.tipHash) requestBlocks(socket);
      return;
    }
    if (message.type === "getblocks") {
      const blocks = opts.chain.blockList();
      const index = blocks.findIndex((block) => block.hash === message.fromHash);
      send(socket, { type: "blocks", blocks: index >= 0 ? blocks.slice(index + 1) : blocks });
      return;
    }
    if (message.type === "blocks") {
      const result = opts.chain.considerBlocks(message.blocks);
      if (result.adopted) {
        opts.log(`adopted height ${opts.chain.height} (${result.reason})`);
        announce();
      } else if (result.reason !== "not longer" && result.reason !== "does not connect" && result.reason !== "empty chain") {
        opts.log(`rejected chain: ${result.reason}`);
      }
      return;
    }
    const added = opts.chain.addTx(message.tx);
    if (added.ok && !added.duplicate) broadcast({ type: "tx", tx: added.tx }, socket);
  };

  const track = (socket: WebSocket, url: string) => {
    if (sockets.some((peer) => peer.socket === socket)) return;
    const peer: Peer = { socket, url, height: 0, tip: "" };
    sockets.push(peer);
    socket.on("message", (data) => onMessage(socket, data));
    socket.on("close", () => {
      const index = sockets.findIndex((item) => item.socket === socket);
      if (index >= 0) sockets.splice(index, 1);
    });
    socket.on("error", () => socket.close());
    send(socket, { type: "hello", height: opts.chain.height, tip: opts.chain.tipHash });
    opts.log(`peer connected ${url}`);
  };

  const dial = (url: string) => {
    if (dialing.has(url) || sockets.some((peer) => peer.url === url && peer.socket.readyState === WebSocket.OPEN)) return;
    dialing.add(url);
    const socket = new WebSocket(url);
    const giveUp = setTimeout(() => {
      if (socket.readyState !== WebSocket.OPEN) socket.terminate();
    }, 4_000);
    const finish = () => {
      clearTimeout(giveUp);
      dialing.delete(url);
    };
    socket.once("open", () => {
      finish();
      track(socket, url);
    });
    socket.once("error", () => {
      finish();
      socket.close();
    });
    socket.once("close", finish);
  };

  wss.on("connection", (socket, request) => {
    const remote = request.socket.remoteAddress ?? "peer";
    const port = request.socket.remotePort ?? 0;
    track(socket, `inbound://${remote}:${port}`);
  });

  for (const url of urls) dial(url);
  const timer = setInterval(() => {
    for (const url of urls) dial(url);
    if (sockets.length > 0) announce();
  }, 1000);

  return {
    port: bound.port,
    broadcastInv: announce,
    broadcastTx: (tx) => broadcast({ type: "tx", tx }),
    addPeers: (extra) => {
      for (const url of extra) {
        if (!urls.includes(url)) urls.push(url);
        dial(url);
      }
    },
    peers: () => sockets.filter((peer) => peer.socket.readyState === WebSocket.OPEN).map(({ url, height, tip }) => ({ url, height, tip })),
    peerCount: () => sockets.filter((peer) => peer.socket.readyState === WebSocket.OPEN).length,
    stop: async () => {
      clearInterval(timer);
      for (const peer of [...sockets]) peer.socket.terminate();
      sockets.length = 0;
      await new Promise<void>((resolve, reject) => {
        wss.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
