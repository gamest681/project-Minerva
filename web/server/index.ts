import type { Server } from 'node:http';
import { NODE_PORTS } from '../shared/nodes.ts';
import { loadCoin, type LoadedCoin } from './coin.ts';
import { createApp } from './app.ts';
import { DemoNode } from './node.ts';
import { loadSpotPrice } from './shares-loader.ts';

export type RunningNodes = {
  nodes: DemoNode[];
  servers: Server[];
  close: () => Promise<void>;
};

function listen(node: DemoNode): Promise<Server> {
  const app = createApp(node);
  return new Promise((resolve, reject) => {
    const server = app.listen(node.port, '127.0.0.1');
    server.once('listening', () => resolve(server));
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        reject(new Error(`Port ${node.port} is already in use. Stop the other process, then run npm run dev again.`));
        return;
      }
      reject(error);
    });
  });
}

export async function startNodes(coin: LoadedCoin = loadCoin()): Promise<RunningNodes> {
  const pricing = await loadSpotPrice();
  const nodes = NODE_PORTS.map(
    (port) =>
      new DemoNode({
        coin,
        port,
        peerPorts: NODE_PORTS.filter((peer) => peer !== port),
        maxDifficulty: 2,
      }),
  );
  for (const node of nodes) node.spotPrice = pricing.spotPrice;
  const servers: Server[] = [];
  try {
    for (const node of nodes) servers.push(await listen(node));
  } catch (error) {
    await Promise.all(servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
    for (const node of nodes) node.stop();
    throw error;
  }
  console.log(`Share price source: ${pricing.source === 'package' ? 'packages/shares' : 'web demo AMM'}`);
  return {
    nodes,
    servers,
    close: () =>
      Promise.all(
        servers.map(
          (server) =>
            new Promise<void>((resolve) => {
              server.close(() => resolve());
            }),
        ),
      ).then(() => {
        for (const node of nodes) node.stop();
      }),
  };
}
