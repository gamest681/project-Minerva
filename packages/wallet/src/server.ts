import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { loadCoinConfig, walletPackageRoot, type CoinConfig } from "./coinConfig.js";
import { DEMO_MESSAGE, DEFAULT_PORT } from "./demo.js";
import { coinsToMicros, formatMicros, isSafeInteger } from "./format.js";
import { balanceJson, createLedger, LedgerError, type Ledger } from "./ledger.js";
import { signTx, type StoredTransfer } from "./tx.js";
import { createWallet, importWallet, isAddress } from "./wallet.js";

const MAX_BODY = 64 * 1024;

export interface NodeOptions {
  config?: CoinConfig;
  ledger?: Ledger;
  port?: number;
  host?: string;
  now?: () => number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function explorerFile(): string {
  const file = path.resolve(walletPackageRoot, "src/explorer.html");
  if (!existsSync(file)) {
    throw new Error("explorer page is missing");
  }
  return file;
}

function sendJson(res: ServerResponse, status: number, body: unknown, extra: Record<string, string> = {}): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "access-control-allow-origin": "*",
    ...extra,
  });
  res.end(JSON.stringify(body));
}

function sendHtml(res: ServerResponse, html: string): void {
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(html);
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new LedgerError("invalid_tx", "body too large", 413));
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
        reject(new LedgerError("invalid_tx", "invalid JSON", 400));
      }
    });
    req.on("error", reject);
  });
}

function publicTx(tx: StoredTransfer) {
  return {
    id: tx.id,
    from: tx.from,
    to: tx.to,
    amount: tx.amount,
    nonce: tx.nonce,
    timestamp: tx.timestamp,
    publicKey: tx.publicKey,
    signature: tx.signature,
  };
}

function healthBody(ledger: Ledger) {
  const { config } = ledger;
  return {
    ok: true,
    brand: "Minerva",
    network: "minerva-test",
    message: DEMO_MESSAGE,
    coin: {
      name: config.name,
      symbol: config.symbol,
      microsPerCoin: config.microsPerCoin,
      faucetDripMicros: config.faucetDripMicros,
      faucetCooldownSeconds: config.faucetCooldownMs / 1000,
    },
    faucetAddress: ledger.faucetAddress,
    txCount: ledger.txCount(),
  };
}

function addressBody(ledger: Ledger, address: string) {
  const balanceMicros = balanceJson(ledger.getBalanceMicros(address));
  return {
    address,
    balanceMicros,
    balance: formatMicros(balanceMicros, ledger.config.microsPerCoin),
    nonce: ledger.getNonce(address),
    coin: { name: ledger.config.name, symbol: ledger.config.symbol },
    txs: ledger.txsForAddress(address).map(publicTx),
  };
}

function limitOf(raw: string | null): number {
  if (raw === null || raw.length === 0) return 50;
  const parsed = Number(raw);
  if (!isSafeInteger(parsed) || parsed <= 0) {
    throw new LedgerError("invalid_tx", "invalid limit", 400);
  }
  return parsed;
}

async function handle(req: IncomingMessage, res: ServerResponse, ledger: Ledger): Promise<void> {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,POST,OPTIONS",
      "access-control-allow-headers": "content-type",
    });
    res.end();
    return;
  }

  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  const { pathname } = url;

  if (req.method === "GET" && (pathname === "/" || pathname === "/explorer")) {
    sendHtml(res, readFileSync(explorerFile(), "utf8"));
    return;
  }

  if (req.method === "GET" && pathname === "/health") {
    sendJson(res, 200, healthBody(ledger));
    return;
  }

  if (req.method === "GET" && pathname === "/txs") {
    sendJson(res, 200, { txs: ledger.listTxs(limitOf(url.searchParams.get("limit"))).map(publicTx) });
    return;
  }

  if (req.method === "GET" && pathname.startsWith("/tx/")) {
    const id = decodeURIComponent(pathname.slice("/tx/".length));
    if (!/^[0-9a-f]{64}$/.test(id)) {
      throw new LedgerError("invalid_tx", "invalid tx id", 400);
    }
    const tx = ledger.getTx(id);
    if (!tx) {
      throw new LedgerError("not_found", "transaction not found", 404);
    }
    sendJson(res, 200, publicTx(tx));
    return;
  }

  if (req.method === "GET" && pathname.startsWith("/address/")) {
    const address = decodeURIComponent(pathname.slice("/address/".length));
    sendJson(res, 200, addressBody(ledger, address));
    return;
  }

  if (req.method === "POST" && pathname === "/wallets") {
    const wallet = createWallet();
    sendJson(res, 200, {
      address: wallet.address,
      publicKey: wallet.publicKey,
      privateKey: wallet.privateKey,
      warning: "Test key for the Minerva test network demo. Test coins only. Not real money.",
    });
    return;
  }

  if (req.method === "POST" && pathname === "/wallets/import") {
    const body = await readBody(req);
    if (!isRecord(body) || typeof body.privateKey !== "string") {
      throw new LedgerError("invalid_tx", "privateKey is required", 400);
    }
    const wallet = importWallet(body.privateKey);
    sendJson(res, 200, {
      address: wallet.address,
      publicKey: wallet.publicKey,
      privateKey: wallet.privateKey,
      warning: "Test key for the Minerva test network demo. Test coins only. Not real money.",
    });
    return;
  }

  if (req.method === "POST" && pathname === "/faucet") {
    const body = await readBody(req);
    if (!isRecord(body) || typeof body.address !== "string") {
      throw new LedgerError("invalid_tx", "address is required", 400);
    }
    const tx = ledger.faucet(body.address);
    sendJson(res, 200, publicTx(tx));
    return;
  }

  if (req.method === "POST" && pathname === "/tx") {
    const body = await readBody(req);
    const tx = ledger.apply(body);
    sendJson(res, 200, publicTx(tx));
    return;
  }

  if (req.method === "POST" && pathname === "/transfer") {
    const body = await readBody(req);
    if (!isRecord(body) || typeof body.privateKey !== "string" || typeof body.to !== "string") {
      throw new LedgerError("invalid_tx", "privateKey and to are required", 400);
    }
    if (!isAddress(body.to)) {
      throw new LedgerError("invalid_tx", "invalid address", 400);
    }
    const wallet = importWallet(body.privateKey);
    let amountMicros: number;
    if (body.amountMicros !== undefined) {
      if (!isSafeInteger(body.amountMicros) || body.amountMicros <= 0) {
        throw new LedgerError("invalid_tx", "amountMicros must be a positive integer", 400);
      }
      amountMicros = body.amountMicros;
    } else if (body.amountCoins !== undefined) {
      if (!isSafeInteger(body.amountCoins) || body.amountCoins <= 0) {
        throw new LedgerError("invalid_tx", "amountCoins must be a positive integer", 400);
      }
      amountMicros = coinsToMicros(body.amountCoins, ledger.config.microsPerCoin);
    } else {
      throw new LedgerError("invalid_tx", "amountCoins or amountMicros is required", 400);
    }
    const signed = signTx(
      {
        from: wallet.address,
        to: body.to,
        amount: amountMicros,
        nonce: ledger.getNonce(wallet.address),
        timestamp: Date.now(),
        publicKey: wallet.publicKey,
      },
      wallet.privateKey,
    );
    const tx = ledger.apply(signed);
    sendJson(res, 200, publicTx(tx));
    return;
  }

  sendJson(res, 404, { error: "not found", code: "not_found" });
}

export function startServer(options: NodeOptions = {}): Promise<{ server: Server; port: number; ledger: Ledger; url: string }> {
  const config = options.config ?? options.ledger?.config ?? loadCoinConfig();
  const ledger = options.ledger ?? createLedger({ config, now: options.now });
  const port = options.port ?? DEFAULT_PORT;
  const host = options.host ?? "127.0.0.1";

  const server = createServer((req, res) => {
    handle(req, res, ledger).catch((error: unknown) => {
      if (error instanceof LedgerError) {
        const headers: Record<string, string> = {};
        if (typeof error.details.retryAfterMs === "number") {
          headers["retry-after"] = String(Math.ceil(error.details.retryAfterMs / 1000));
        }
        sendJson(res, error.status, { error: error.message, code: error.code, ...error.details }, headers);
        return;
      }
      const message = error instanceof Error ? error.message : "bad request";
      sendJson(res, 400, { error: message, code: "bad_request" });
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      const bound = typeof address === "object" && address ? address.port : port;
      resolve({ server, port: bound, ledger, url: `http://${host}:${bound}` });
    });
  });
}

async function main(): Promise<void> {
  const config = loadCoinConfig();
  const { url } = await startServer({ config, port: DEFAULT_PORT });
  console.log(DEMO_MESSAGE);
  console.log(`listening on ${url}`);
  console.log(`coin ${config.name} (${config.symbol}) from ${config.sourcePath}`);
  console.log(`faucet ${config.faucetAddress}`);
  console.log(`1 ${config.symbol} = ${config.microsPerCoin} micros`);
  console.log(`drip ${formatMicros(config.faucetDripMicros, config.microsPerCoin)} ${config.symbol}`);
}

const entry = process.argv[1] ?? "";
if (entry.endsWith(`${path.sep}server.ts`) || entry.endsWith(`${path.sep}server.js`)) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "failed to start";
    console.error(message);
    process.exit(1);
  });
}
