import { useEffect, useState } from 'react';
import { shortId, formatWhen } from '@shared/format';
import { api, type Block, type Transfer } from '../api';
import { useApp } from '../state';

function txLabel(tx: Transfer): string {
  if (tx.type && tx.type !== 'transfer') return tx.type.replace(/_/g, ' ');
  return `${shortId(tx.from, 8, 4)} → ${shortId(tx.to ?? '', 8, 4)}`;
}

export function ChainPage() {
  const { port, setPort, wallet, sync, pushToast, bump } = useApp();
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [waiting, setWaiting] = useState<Transfer[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancel = false;
    async function load() {
      try {
        const [chain, mempool] = await Promise.all([
          api<{ blocks: Block[] }>(port, '/chain'),
          api<{ txs: Transfer[] }>(port, '/mempool'),
        ]);
        if (cancel) return;
        setBlocks([...chain.blocks].reverse().slice(0, 12));
        setWaiting(mempool.txs);
        setError('');
      } catch (loadError) {
        if (!cancel) setError(loadError instanceof Error ? loadError.message : 'Could not read this node');
      }
    }
    void load();
    const timer = setInterval(() => void load(), 2500);
    return () => {
      cancel = true;
      clearInterval(timer);
    };
  }, [port]);

  async function onMine() {
    if (!wallet) return;
    setBusy(true);
    try {
      const body = await api<{ block: Block }>(port, '/mine', {
        method: 'POST',
        body: JSON.stringify({ address: wallet.address }),
      });
      pushToast('ok', `Mined block ${body.block.index}.`);
      bump();
    } catch (mineError) {
      pushToast('bad', mineError instanceof Error ? mineError.message : 'Mine failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-scroll" data-testid="chain">
      <div className="node-row">
        {sync.map((node) => (
          <button
            key={node.port}
            type="button"
            className={node.port === port ? 'node-tile on' : 'node-tile'}
            onClick={() => setPort(node.port)}
            data-testid={`node-${node.port}`}
          >
            <span className={node.ok ? 'dot on' : 'dot'} />
            <strong className="num">{node.port}</strong>
            <span className="num">{node.ok ? `h ${node.height}` : 'offline'}</span>
            <span>{node.ok ? `${node.peers} peers` : 'no response'}</span>
          </button>
        ))}
        <button type="button" className="primary" data-testid="mine-button" disabled={!wallet || busy} onClick={() => void onMine()}>
          {busy ? 'Mining…' : 'Mine Block'}
        </button>
      </div>
      {error ? <p className="banner-error">{error}</p> : null}
      <div className="split-panels">
        <section className="panel">
          <header className="panel-head">
            <h2>Recent blocks</h2>
            <span className="fine">node {port}</span>
          </header>
          <ul className="tape">
            {blocks.map((block) => (
              <li key={block.hash}>
                <span className="num">#{block.index}</span>
                <span className="num">{shortId(block.hash, 10, 6)}</span>
                <span>{block.txs.length} tx</span>
                <span>{formatWhen(block.timestamp)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <header className="panel-head">
            <h2>Mempool</h2>
            <span className="num">{waiting.length}</span>
          </header>
          {waiting.length === 0 ? <p className="empty">No waiting transactions.</p> : null}
          <ul className="tape">
            {waiting.map((tx) => (
              <li key={tx.id}>
                <span>{txLabel(tx)}</span>
                <span className="num">{shortId(tx.id, 8, 4)}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
