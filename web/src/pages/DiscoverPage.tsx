import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArtThumb } from '../components/Art';
import { Sparkline } from '../components/Charts';
import { useBoard } from '../lib/board';
import { ageLabel, compactMicros, type BoardRow } from '../lib/market';
import { useQuickBuy } from '../lib/useQuickBuy';
import { useApp } from '../state';

type SortKey = 'age' | 'price' | 'mc' | 'vol' | 'holders' | 'curve' | 'change';

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'age', label: 'Age' },
  { key: 'price', label: 'Price' },
  { key: 'mc', label: 'MC' },
  { key: 'vol', label: 'Vol' },
  { key: 'holders', label: 'Holders' },
  { key: 'curve', label: 'Curve' },
  { key: 'change', label: 'Chg' },
];

function valueOf(row: BoardRow, key: SortKey): number {
  if (key === 'age') return row.market.openedAt ?? 0;
  if (key === 'price') return row.market.spotPriceMicros;
  if (key === 'mc') return row.cap;
  if (key === 'vol') return row.volume;
  if (key === 'holders') return row.holders;
  if (key === 'curve') return row.progress;
  return row.market.openingPriceMicros > 0 ? (row.market.spotPriceMicros - row.market.openingPriceMicros) / row.market.openingPriceMicros : 0;
}

export function DiscoverPage() {
  const { coin } = useApp();
  const { rows, error, loading } = useBoard();
  const { buy, busy } = useQuickBuy();
  const navigate = useNavigate();
  const [sort, setSort] = useState<SortKey>('age');
  const [dir, setDir] = useState<'desc' | 'asc'>('desc');
  const scale = coin?.microsPerCoin ?? 1_000_000;
  const ordered = useMemo(() => {
    const next = [...rows];
    next.sort((a, b) => {
      const delta = valueOf(a, sort) - valueOf(b, sort);
      return dir === 'asc' ? delta : -delta;
    });
    return next;
  }, [rows, sort, dir]);

  function onSort(key: SortKey) {
    if (key === sort) setDir((current) => (current === 'desc' ? 'asc' : 'desc'));
    else {
      setSort(key);
      setDir('desc');
    }
  }

  return (
    <div className="page-scroll" data-testid="discover">
      {error ? <p className="banner-error">{error}</p> : null}
      <table className="dense">
        <thead>
          <tr>
            <th>Art</th>
            <th>Name</th>
            {COLUMNS.map((column) => (
              <th key={column.key}>
                <button type="button" className={sort === column.key ? 'sort on' : 'sort'} onClick={() => onSort(column.key)}>
                  {column.label}
                  {sort === column.key ? (dir === 'desc' ? ' ↓' : ' ↑') : ''}
                </button>
              </th>
            ))}
            <th />
            <th />
          </tr>
        </thead>
        <tbody>
          {ordered.map((row) => {
            const prices = [row.market.openingPriceMicros, ...row.market.trades.map((trade) => trade.priceMicros)].filter((price) => price > 0);
            return (
              <tr key={row.nft.id} className="click-row" onClick={() => navigate(`/nfts/${row.nft.id}`)}>
                <td>
                  <ArtThumb imageUrl={row.nft.imageUrl} name={row.nft.name} progress={row.progress} />
                </td>
                <td>
                  <strong>{row.nft.name}</strong>
                  <span className="ticker">${row.ticker}</span>
                </td>
                <td className="num">{ageLabel(row.market.openedAt)}</td>
                <td className="num">{row.market.issued ? compactMicros(row.market.spotPriceMicros, scale) : '—'}</td>
                <td className="num">{compactMicros(row.cap, scale)}</td>
                <td className="num">{compactMicros(row.volume, scale)}</td>
                <td className="num">{row.holders}</td>
                <td className="num">{row.progress}%</td>
                <td className={row.change.up ? 'up num' : 'down num'}>{row.change.text}</td>
                <td>
                  <Sparkline points={prices} up={row.change.up} />
                </td>
                <td>
                  <button
                    type="button"
                    className="qbuy tiny"
                    data-testid="quick-buy"
                    disabled={!row.market.issued || busy === row.nft.id}
                    onClick={(event) => {
                      event.stopPropagation();
                      void buy(row.nft.id, row.nft.name);
                    }}
                  >
                    {busy === row.nft.id ? '…' : '⚡ Quick Buy'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!loading && ordered.length === 0 ? <p className="empty">No NFTs match that search.</p> : null}
    </div>
  );
}
