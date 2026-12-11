import { useEffect, useState } from 'react';
import { NODE_PORTS, type NodePort } from '@shared/nodes';
import { formatWhen, shortId } from '@shared/format';
import { api, type Block, type CoinInfo, type Transfer } from '../api';
import { Note } from '../components/Note';
import { formatCoin } from '../money';
import { useApp } from '../state';

function txLabel(tx: Transfer): string {
  if (tx.type && tx.type !== 'transfer') return tx.type.replace(/_/g, ' ');
  return `${shortId(tx.from, 10, 4)} → ${shortId(tx.to ?? '', 10, 4)}`;
}

function txAmount(tx: Transfer, coin: CoinInfo | null): string {
  if (typeof tx.amount !== 'number') return '';
  return coin ? formatCoin(tx.amount, coin) : String(tx.amount);
}

type Snap = {
  port: NodePort;
  online: boolean;
  height: number;
  mempool: number;
  peers: number;
};

export function ExplorerPage() {
  const { port, setPort, coin } = useApp();
  const [snaps, setSnaps] = useState<Snap[]>([]);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [txs, setTxs] = useState<Transfer[]>([]);
  const [waiting, setWaiting] = useState<Transfer[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancel = false;
    async function load() {
      const next = await Promise.all(
        NODE_PORTS.map(async (item) => {
          try {
            const [health, peers] = await Promise.all([
              api<{ height: number; mempool: number }>(item, '/health'),
              api<{ peers: string[] }>(item, '/peers'),
            ]);
            return { port: item, online: true, height: health.height, mempool: health.mempool, peers: peers.peers.length };
          } catch {
            return { port: item, online: false, height: 0, mempool: 0, peers: 0 };
          }
        }),
      );
      if (cancel) return;
      setSnaps(next);
      try {
        const [chain, txBody, mempool] = await Promise.all([
          api<{ blocks: Block[] }>(port, '/chain'),
          api<{ txs: Transfer[] }>(port, '/txs'),
          api<{ txs: Transfer[] }>(port, '/mempool'),
        ]);
        if (cancel) return;
        setBlocks([...chain.blocks].reverse());
        setTxs(txBody.txs);
        setWaiting(mempool.txs);
        setError('');
      } catch (loadError) {
        if (cancel) return;
        setError(loadError instanceof Error ? loadError.message : 'Could not read this node');
      }
    }
    void load();
    const timer = setInterval(() => void load(), 3000);
    return () => {
      cancel = true;
      clearInterval(timer);
    };
  }, [port]);

  return (
    <div className="page">
      <header className="page-head">
        <h1>Explorer</h1>
        <p>Three nodes keep one chain. A block mined on any node is copied by the others when it is the longest valid chain.</p>
      </header>
      <div className="node-grid">
        {NODE_PORTS.map((item) => {
          const snap = snaps.find((row) => row.port === item);
          const selected = item === port;
          return (
            <button
              key={item}
              type="button"
              className={selected ? 'node-card selected' : 'node-card'}
              aria-pressed={selected}
              data-testid={`node-${item}`}
              onClick={() => setPort(item)}
            >
              <span className="eyebrow">Node {item}</span>
              <strong data-testid={selected ? 'explorer-height' : undefined}>
                {snap?.online ? `height ${snap.height}` : 'offline'}
              </strong>
              <span>{snap?.online ? `${snap.peers} peers · ${snap.mempool} waiting` : 'No response'}</span>
            </button>
          );
        })}
      </div>
      {error ? <Note kind="bad" text={error} /> : null}
      <div className="grid-2">
        <section className="card">
          <h2>Blocks on {port}</h2>
          <ul className="list" data-testid="block-list">
            {blocks.slice(0, 8).map((block) => (
              <li key={block.hash}>
                <div>
                  <strong>#{block.index}</strong>
                  <span className="mono">{shortId(block.hash, 10, 6)}</span>
                </div>
                <span>
                  {block.txs.length} tx · {formatWhen(block.timestamp)}
                </span>
                <span className="mono">miner {shortId(block.miner, 10, 4)}</span>
                <span>{coin && block.reward ? formatCoin(block.reward, coin) : block.reward ? 'reward' : 'genesis'}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <h2>Transactions</h2>
          {txs.length === 0 ? <p className="muted">No confirmed transactions on this chain yet.</p> : null}
          <ul className="list" data-testid="tx-list">
            {txs.slice(0, 8).map((tx) => (
              <li key={tx.id}>
                <div>
                  <strong className="mono">{shortId(tx.id, 10, 6)}</strong>
                  <span>{txLabel(tx)}</span>
                </div>
                <span>{txAmount(tx, coin)}</span>
              </li>
            ))}
          </ul>
          {waiting.length > 0 ? (
            <>
              <h3>Mempool</h3>
              <ul className="list">
                {waiting.map((tx) => (
                  <li key={tx.id}>
                    <span className="mono">{shortId(tx.id, 10, 6)}</span>
                    <span>{txLabel(tx)}</span>
                    <span>{txAmount(tx, coin)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
