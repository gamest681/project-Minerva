import { createServer } from 'vite';
import { loadCoin } from './coin.ts';

const coin = loadCoin();
const vite = await createServer({
  configFile: new URL('../vite.config.ts', import.meta.url).pathname,
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
});

await vite.listen();

console.log('');
console.log('Minerva test network demo. Test coins only. Not real money.');
console.log('Web app   http://127.0.0.1:5173');
console.log('Nodes     http://127.0.0.1:3001  http://127.0.0.1:3002  http://127.0.0.1:3003');
console.log(`Coin      ${coin.name} (${coin.symbol}) from ${coin.source}`);
console.log('Start the three chain nodes from the repo root with: docker compose up --build');
console.log('The faucet private key in coin config is a published test key.');
console.log('');

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  await vite.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
