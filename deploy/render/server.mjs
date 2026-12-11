import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const distDir = path.join(root, 'web/dist');
const cli = path.join(root, 'packages/chain/dist/cli.js');
const coinConfig = process.env.COIN_CONFIG ?? path.join(root, 'config/coin.json');
const dataRoot = process.env.DATA_ROOT ?? '/tmp/minerva';

const NODES = [
  { rpc: 3001, p2p: 4001, peers: 'ws://127.0.0.1:4002,ws://127.0.0.1:4003' },
  { rpc: 3002, p2p: 4002, peers: 'ws://127.0.0.1:4001,ws://127.0.0.1:4003' },
  { rpc: 3003, p2p: 4003, peers: 'ws://127.0.0.1:4001,ws://127.0.0.1:4002' },
];

const INTERNAL_PORTS = new Set([3001, 3002, 3003, 4001, 4002, 4003]);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

function publicPort() {
  const raw = process.env.PORT ?? '10000';
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('PORT must be an integer from 1 to 65535');
    process.exit(1);
  }
  if (INTERNAL_PORTS.has(port)) {
    console.error(`PORT ${port} belongs to an internal node. Use another port.`);
    process.exit(1);
  }
  return port;
}

function requireFile(file, label) {
  if (!fs.existsSync(file)) {
    console.error(`Missing ${label}: ${file}`);
    process.exit(1);
  }
}

requireFile(cli, 'chain node');
requireFile(path.join(distDir, 'index.html'), 'built web app');
requireFile(coinConfig, 'coin config');

const port = publicPort();
const children = new Map();
let shuttingDown = false;

function childOptions() {
  const existing = process.env.NODE_OPTIONS ?? '';
  const cap = existing.includes('max-old-space-size') ? existing : `${existing} --max-old-space-size=96`.trim();
  return cap;
}

function startNode(spec) {
  fs.mkdirSync(path.join(dataRoot, `node${spec.rpc}`), { recursive: true });
  const child = spawn(process.execPath, [cli], {
    cwd: root,
    env: {
      ...process.env,
      RPC_PORT: String(spec.rpc),
      P2P_PORT: String(spec.p2p),
      PEERS: spec.peers,
      DATA_DIR: path.join(dataRoot, `node${spec.rpc}`),
      COIN_CONFIG: coinConfig,
      AUTO_MINE: 'false',
      RPC_HOST: '127.0.0.1',
      NODE_OPTIONS: childOptions(),
    },
    stdio: 'inherit',
  });
  children.set(spec.rpc, child);
  child.on('error', (error) => {
    console.error(`[node ${spec.rpc}] failed to start: ${error.message}`);
  });
  child.on('exit', (code, signal) => {
    if (children.get(spec.rpc) === child) children.delete(spec.rpc);
    if (shuttingDown) return;
    console.error(`[node ${spec.rpc}] exited code=${code ?? ''} signal=${signal ?? ''}; restarting`);
    setTimeout(() => {
      if (!shuttingDown) startNode(spec);
    }, 1000);
  });
}

async function readNodeHealth(rpc) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(`http://127.0.0.1:${rpc}/health`, { signal: controller.signal });
    const body = await response.json();
    const record = body && typeof body === 'object' ? body : {};
    return {
      port: rpc,
      ok: response.ok && record.ok === true,
      height: record.height,
      peerCount: record.peerCount,
    };
  } catch {
    return { port: rpc, ok: false };
  } finally {
    clearTimeout(timer);
  }
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function proxyNode(req, res, rpc, upstreamPath) {
  const headers = { ...req.headers, host: `127.0.0.1:${rpc}` };
  delete headers.connection;
  const upstream = http.request(
    {
      hostname: '127.0.0.1',
      port: rpc,
      path: upstreamPath,
      method: req.method,
      headers,
    },
    (up) => {
      const responseHeaders = { ...up.headers };
      delete responseHeaders.connection;
      delete responseHeaders['transfer-encoding'];
      res.writeHead(up.statusCode ?? 502, responseHeaders);
      up.pipe(res);
    },
  );
  upstream.on('error', () => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    sendJson(res, 502, { error: `Node ${rpc} is not responding` });
  });
  req.pipe(upstream);
}

function safeStaticPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const rel = path.normalize(decoded).replace(/^[/\\]+/, '');
  const file = path.resolve(distDir, rel);
  if (file !== distDir && !file.startsWith(distDir + path.sep)) return null;
  return file;
}

function sendFile(req, res, file) {
  const stat = fs.statSync(file);
  const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const cache = file.endsWith(`${path.sep}index.html`) ? 'no-store' : 'public, max-age=31536000, immutable';
  res.writeHead(200, {
    'content-type': type,
    'content-length': stat.size,
    'cache-control': cache,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(file).pipe(res);
}

function serveStatic(req, res, pathname) {
  const resolved = safeStaticPath(pathname);
  if (!resolved) {
    sendJson(res, 400, { error: 'Bad path' });
    return;
  }
  let file = resolved;
  const exists = fs.existsSync(file) && fs.statSync(file).isFile();
  if (!exists) {
    if (path.extname(pathname)) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    file = path.join(distDir, 'index.html');
  }
  sendFile(req, res, file);
}

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
  const pathname = requestUrl.pathname;

  if (req.method === 'GET' && pathname === '/health') {
    const nodes = await Promise.all(NODES.map((spec) => readNodeHealth(spec.rpc)));
    const ok = nodes.every((node) => node.ok);
    sendJson(res, ok ? 200 : 503, { ok, service: 'minerva', nodes });
    return;
  }

  const nodeMatch = pathname.match(/^\/nodes\/(3001|3002|3003)(\/.*)?$/);
  if (nodeMatch && req.method !== 'CONNECT') {
    const rpc = Number(nodeMatch[1]);
    const upstreamPath = `${nodeMatch[2] && nodeMatch[2].length > 0 ? nodeMatch[2] : '/'}${requestUrl.search}`;
    proxyNode(req, res, rpc, upstreamPath);
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(req, res, pathname);
    return;
  }

  sendJson(res, 404, { error: 'Not found' });
});

server.requestTimeout = 0;
server.headersTimeout = 60_000;

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`stopping (${signal})`);
  for (const child of children.values()) child.kill('SIGTERM');
  const killTimer = setTimeout(() => {
    for (const child of children.values()) child.kill('SIGKILL');
  }, 4000);
  server.close(() => {
    clearTimeout(killTimer);
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 8000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

try {
  const { seedTrenches } = await import('./seed.mjs');
  await seedTrenches({
    dataRoot,
    coinConfig,
    rpcPorts: NODES.map((spec) => spec.rpc),
  });
} catch (error) {
  console.error(`[seed] failed: ${error instanceof Error ? error.stack ?? error.message : error}`);
  process.exit(1);
}

for (const spec of NODES) startNode(spec);

server.on('error', (error) => {
  console.error(error instanceof Error ? error.message : error);
  shutdown('listen-error');
});

server.listen(port, '0.0.0.0', () => {
  console.log('Minerva test network demo. Test coins only. Not real money.');
  console.log(`Web app  http://0.0.0.0:${port}`);
  console.log('Nodes    127.0.0.1:3001  127.0.0.1:3002  127.0.0.1:3003');
});
