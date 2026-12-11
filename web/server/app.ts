import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { HttpError } from './errors.ts';
import type { DemoNode } from './node.ts';

function readBody(req: Request): Record<string, unknown> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  return {};
}

function addressParam(req: Request): string {
  const address = req.params.address;
  return Array.isArray(address) ? address[0] : address;
}

function route(fn: (req: Request, res: Response) => void) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      fn(req, res);
    } catch (error) {
      next(error);
    }
  };
}

export function createApp(node: DemoNode) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '32kb' }));

  app.get('/', route((_req, res) => {
    res.json({
      network: 'minerva-test',
      port: node.port,
      hint: 'Minerva test network demo. Open the web app on port 5173. Test coins only.',
    });
  }));

  app.get('/health', route((_req, res) => res.json(node.health())));
  app.get('/config', route((_req, res) => res.json(node.configPublic())));
  app.get('/chain', route((_req, res) => res.json(node.chain())));
  app.get('/blocks/:hash', route((req, res) => res.json(node.blockByHash(String(req.params.hash)))));
  app.get('/mempool', route((_req, res) => res.json(node.mempoolView())));
  app.get('/peers', route((_req, res) => res.json(node.peers())));
  app.get('/balance/:address', route((req, res) => res.json(node.balance(addressParam(req)))));
  app.get('/tx/:id', route((req, res) => res.json(node.txById(String(req.params.id)))));
  app.get('/txs', route((_req, res) => res.json(node.txs())));
  app.get('/address/:address', route((req, res) => res.json(node.addressInfo(addressParam(req)))));

  app.post('/tx', route((req, res) => res.json({ tx: node.submitTx(req.body) })));
  app.post('/mine', route((req, res) => res.json({ block: node.mine(readBody(req).address) })));
  app.post('/mine/auto', route((req, res) => {
    const body = readBody(req);
    res.json(node.setAutoMine(body.address, body.on));
  }));
  app.post('/faucet', route((req, res) => res.json(node.faucet(readBody(req).address))));

  app.post('/nft/mint', route((req, res) => res.json(node.mintNft(readBody(req)))));
  app.get('/nfts', route((_req, res) => res.json(node.nfts())));
  app.get('/nfts/:id', route((req, res) => res.json(node.nft(String(req.params.id)))));
  app.post('/nfts/:id/shares/issue', route((req, res) => res.json(node.issueShares(String(req.params.id), readBody(req)))));
  app.get('/nfts/:id/market', route((req, res) => {
    const address = typeof req.query.address === 'string' ? req.query.address : undefined;
    res.json(node.market(String(req.params.id), address));
  }));
  app.post('/nfts/:id/shares/buy', route((req, res) => res.json(node.buyShares(String(req.params.id), readBody(req)))));
  app.post('/nfts/:id/shares/sell', route((req, res) => res.json(node.sellShares(String(req.params.id), readBody(req)))));

  app.post('/shops', route((req, res) => res.json(node.createShop(readBody(req)))));
  app.get('/shops', route((_req, res) => res.json(node.shops())));
  app.get('/shops/:id', route((req, res) => res.json(node.shop(String(req.params.id)))));
  app.post('/shops/:id/listings', route((req, res) => res.json(node.listNft(String(req.params.id), readBody(req)))));
  app.post('/listings/:id/buy', route((req, res) => res.json(node.buyListing(String(req.params.id), readBody(req)))));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: error.message, ...error.extra });
      return;
    }
    if (error instanceof SyntaxError) {
      res.status(400).json({ error: 'Malformed JSON' });
      return;
    }
    console.error(`[${node.port}]`, error);
    res.status(500).json({ error: 'Demo node failed' });
  });

  return app;
}
