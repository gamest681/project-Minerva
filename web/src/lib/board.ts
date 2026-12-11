import { useEffect, useState } from 'react';
import { api, type Market, type Nft } from '../api';
import { useApp } from '../state';
import { matchesQuery, toBoardRow, type BoardRow } from './market';

export function useBoard() {
  const { port, refreshKey, wallet, query } = useApp();
  const [rows, setRows] = useState<BoardRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancel = false;
    async function load() {
      try {
        const body = await api<{ nfts: Nft[] }>(port, '/nfts');
        const address = wallet?.address;
        const markets = await Promise.all(
          body.nfts.map((nft) => api<Market>(port, `/nfts/${nft.id}/market${address ? `?address=${address}` : ''}`)),
        );
        if (cancel) return;
        const next = body.nfts.map((nft, index) => toBoardRow(nft, markets[index]!));
        next.sort((a, b) => (b.market.openedAt ?? 0) - (a.market.openedAt ?? 0));
        setRows(next);
        setError('');
      } catch (loadError) {
        if (!cancel) setError(loadError instanceof Error ? loadError.message : 'Could not load the trenches');
      } finally {
        if (!cancel) setLoading(false);
      }
    }
    void load();
    const timer = setInterval(() => void load(), 2500);
    return () => {
      cancel = true;
      clearInterval(timer);
    };
  }, [port, refreshKey, wallet]);

  const visible = rows.filter((row) => matchesQuery(row, query));
  return { rows: visible, all: rows, error, loading };
}
