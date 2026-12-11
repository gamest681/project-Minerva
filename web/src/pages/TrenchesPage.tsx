import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { shortId } from '@shared/format';
import { ArtThumb } from '../components/Art';
import { Sparkline } from '../components/Charts';
import { useBoard } from '../lib/board';
import { ageLabel, compactMicros, type BoardRow, type LaneId } from '../lib/market';
import { useQuickBuy } from '../lib/useQuickBuy';
import { useApp } from '../state';

const LANES: { id: LaneId; title: string; hint: string }[] = [
  { id: 'fresh', title: 'Fresh Drops', hint: 'Curve under 55%' },
  { id: 'stretch', title: 'Final Stretch', hint: 'Curve 55–99%' },
  { id: 'graduated', title: 'Graduated', hint: 'Curve complete' },
];

function Card({ row, scale }: { row: BoardRow; scale: number }) {
  const navigate = useNavigate();
  const { buy, busy } = useQuickBuy();
  const prices = [row.market.openingPriceMicros, ...row.market.trades.map((trade) => trade.priceMicros)].filter((price) => price > 0);
  return (
    <article
      className="tcard"
      data-testid="trench-card"
      onClick={() => navigate(`/nfts/${row.nft.id}`)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') navigate(`/nfts/${row.nft.id}`);
      }}
      role="link"
      tabIndex={0}
    >
      <ArtThumb imageUrl={row.nft.imageUrl} name={row.nft.name} progress={row.progress} />
      <div className="tcard-main">
        <div className="tcard-title">
          <strong>{row.nft.name}</strong>
          <span className="ticker">${row.ticker}</span>
        </div>
        <p className="tcard-meta">
          <span>{ageLabel(row.market.openedAt)}</span>
          <span>{shortId(row.nft.creator, 4, 3)}</span>
          <span>{row.holders} holders</span>
          <span>{row.txs} tx</span>
          <span className="num">{row.progress}%</span>
        </p>
      </div>
      <div className="tcard-side">
        <div className="stat-pair">
          <span>MC</span>
          <b className="num">{compactMicros(row.cap, scale)}</b>
        </div>
        <div className="stat-pair">
          <span>V</span>
          <b className="num">{compactMicros(row.volume, scale)}</b>
        </div>
        <div className="stat-change">
          <b className={row.change.up ? 'up num' : 'down num'}>{row.change.text}</b>
          <Sparkline points={prices} up={row.change.up} />
        </div>
        <button
          type="button"
          className="qbuy"
          data-testid="quick-buy"
          disabled={!row.market.issued || busy === row.nft.id}
          onClick={(event) => {
            event.stopPropagation();
            void buy(row.nft.id, row.nft.name);
          }}
        >
          {busy === row.nft.id ? 'Buying…' : '⚡ Quick Buy'}
        </button>
      </div>
    </article>
  );
}

export function TrenchesPage() {
  const { coin, coinError, setPostOpen } = useApp();
  const { rows, error, loading } = useBoard();
  const [mobile, setMobile] = useState<LaneId>('fresh');
  const scale = coin?.microsPerCoin ?? 1_000_000;

  return (
    <div className="trenches-wrap" data-testid="trenches-board">
      <div className="lane-switch" role="tablist" aria-label="Trench lanes">
        {LANES.map((lane) => (
          <button
            key={lane.id}
            type="button"
            role="tab"
            aria-selected={mobile === lane.id}
            className={mobile === lane.id ? 'pill on' : 'pill'}
            onClick={() => setMobile(lane.id)}
          >
            {lane.title}
          </button>
        ))}
      </div>
      {coinError || error ? <p className="banner-error">{coinError || error}</p> : null}
      <div className="trenches">
        {LANES.map((lane) => {
          const items = rows
            .filter((row) => row.lane === lane.id)
            .slice()
            .sort((a, b) => {
              if (lane.id === 'stretch') return b.progress - a.progress;
              if (lane.id === 'graduated') return b.cap - a.cap;
              return (b.market.openedAt ?? 0) - (a.market.openedAt ?? 0);
            });
          return (
            <section key={lane.id} className={mobile === lane.id ? 'lane on' : 'lane'} data-testid={`lane-${lane.id}`}>
              <header className="lane-head">
                <div>
                  <h2>{lane.title}</h2>
                  <p>{lane.hint}</p>
                </div>
                <span className="num">{items.length}</span>
              </header>
              <div className="lane-scroll">
                {loading && items.length === 0 ? <p className="empty">Waiting for the chain…</p> : null}
                {!loading && items.length === 0 ? (
                  <p className="empty">
                    Nothing in this lane.{' '}
                    <button type="button" className="linkish" onClick={() => setPostOpen(true)}>
                      Post an NFT
                    </button>
                  </p>
                ) : null}
                {items.map((row) => (
                  <Card key={row.nft.id} row={row} scale={scale} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
