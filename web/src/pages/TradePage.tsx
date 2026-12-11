import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { shortId } from '@shared/format';
import { api, type Market, type Nft } from '../api';
import { ArtThumb } from '../components/Art';
import { CandleChart } from '../components/Charts';
import {
  QUICK_PRESETS,
  ageLabel,
  blurbOf,
  buildCandles,
  compactMicros,
  costBasis,
  curveProgress,
  formatChange,
  holdersOf,
  marketCapMicros,
  previewBuy,
  previewSell,
  tickerOf,
  volumeMicros,
  type CandleFrame,
} from '../lib/market';
import { buyShares, sellShares } from '../lib/trade';
import { useApp } from '../state';

const SELL_PCTS = [25, 50, 75, 100];

export function TradePage() {
  const { id = '' } = useParams();
  const { port, coin, wallet, refreshKey, bump, pushToast, quickBuy } = useApp();
  const [nft, setNft] = useState<Nft | null>(null);
  const [market, setMarket] = useState<Market | null>(null);
  const [error, setError] = useState('');
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [frame, setFrame] = useState<CandleFrame>('all');
  const [tab, setTab] = useState<'trades' | 'holders' | 'art'>('trades');
  const [buyCoins, setBuyCoins] = useState(String(quickBuy));
  const [sellPct, setSellPct] = useState(100);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBuyCoins(String(quickBuy));
  }, [quickBuy]);

  useEffect(() => {
    let cancel = false;
    async function load() {
      try {
        const address = wallet?.address ?? '';
        const [nextNft, nextMarket] = await Promise.all([
          api<Nft>(port, `/nfts/${id}`),
          api<Market>(port, `/nfts/${id}/market${address ? `?address=${address}` : ''}`),
        ]);
        if (cancel) return;
        setNft(nextNft);
        setMarket(nextMarket);
        setError('');
      } catch (loadError) {
        if (!cancel) setError(loadError instanceof Error ? loadError.message : 'Could not load this NFT');
      }
    }
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => {
      cancel = true;
      clearInterval(timer);
    };
  }, [port, id, wallet, refreshKey]);

  const scale = coin?.microsPerCoin ?? 1_000_000;
  const ticker = nft ? tickerOf(nft.name, nft.description) : '';
  const progress = nft && market ? curveProgress(nft.shareSupply, market.shareReserve, market.issued) : 0;
  const change = market?.issued ? formatChange(market.spotPriceMicros, market.openingPriceMicros) : { text: '0.0%', up: true };
  const holders = useMemo(() => (nft && market ? holdersOf(market.trades, nft.shareSupply) : []), [nft, market]);
  const candles = useMemo(() => {
    if (!market?.issued) return [];
    const points = [
      ...(market.openedAt ? [{ priceMicros: market.openingPriceMicros, timestamp: market.openedAt, coinMicros: 0 }] : []),
      ...market.trades.map((trade) => ({ priceMicros: trade.priceMicros, timestamp: trade.timestamp, coinMicros: trade.coinMicros })),
    ];
    return buildCandles(points, frame);
  }, [market, frame]);
  const basis = market && wallet ? costBasis(market.trades, wallet.address, market.spotPriceMicros, market.shareBalance) : null;
  const buyMicros = useMemo(() => {
    if (!coin) return 0;
    if (!/^\d+(\.\d{1,6})?$/.test(buyCoins.trim())) return 0;
    const micros = Math.round(Number(buyCoins) * coin.microsPerCoin);
    return Number.isSafeInteger(micros) ? micros : 0;
  }, [buyCoins, coin]);
  const sellSharesCount = market ? Math.floor((market.shareBalance * sellPct) / 100) : 0;
  const buyPreview = market?.issued ? previewBuy(market.coinReserve, market.shareReserve, buyMicros) : null;
  const sellPreview = market?.issued ? previewSell(market.coinReserve, market.shareReserve, sellSharesCount) : null;
  const impact = (() => {
    if (!market?.issued || market.spotPriceMicros <= 0) return null;
    const next = side === 'buy' ? buyPreview?.spot : sellPreview?.spot;
    if (!next) return null;
    return ((next - market.spotPriceMicros) / market.spotPriceMicros) * 100;
  })();

  async function onBuy() {
    if (!wallet || !nft || buyMicros <= 0) return;
    setBusy(true);
    try {
      const result = await buyShares(port, nft.id, wallet.privateKey, buyMicros);
      pushToast('ok', `Bought ${result.sharesOut.toLocaleString()} shares.`);
      bump();
    } catch (buyError) {
      pushToast('bad', buyError instanceof Error ? buyError.message : 'Buy failed');
    } finally {
      setBusy(false);
    }
  }

  async function onSell() {
    if (!wallet || !nft || sellSharesCount <= 0) return;
    setBusy(true);
    try {
      const result = await sellShares(port, nft.id, wallet.privateKey, sellSharesCount);
      pushToast('ok', coin ? `Sold shares for ${compactMicros(result.coinsOut, scale)} ${coin.symbol}.` : 'Sold shares.');
      bump();
    } catch (sellError) {
      pushToast('bad', sellError instanceof Error ? sellError.message : 'Sell failed');
    } finally {
      setBusy(false);
    }
  }

  async function copyTicker() {
    try {
      await navigator.clipboard.writeText(`$${ticker}`);
      pushToast('ok', 'Ticker copied.');
    } catch {
      pushToast('bad', 'Could not copy the ticker');
    }
  }

  return (
    <div className="trade-page" data-testid="trade-terminal">
      <header className="trade-top">
        <Link to="/" className="ghost back-link">
          ← Trenches
        </Link>
        {nft ? <ArtThumb imageUrl={nft.imageUrl} name={nft.name} progress={progress} /> : null}
        <div className="trade-id">
          <h1>{nft?.name ?? 'NFT'}</h1>
          <button type="button" className="ticker-btn" onClick={() => void copyTicker()}>
            ${ticker || '—'}
          </button>
        </div>
        <div className="trade-stats">
          <Stat label="Price" value={market?.issued ? compactMicros(market.spotPriceMicros, scale) : '—'} />
          <Stat label="MC" value={nft && market?.issued ? compactMicros(marketCapMicros(market.spotPriceMicros, nft.shareSupply), scale) : '—'} />
          <Stat label="Vol" value={market ? compactMicros(volumeMicros(market.trades), scale) : '—'} />
          <Stat label="Holders" value={String(holders.length)} />
          <Stat label="Curve" value={`${progress}%`} />
          <Stat label="Chg" value={change.text} tone={change.up ? 'up' : 'down'} />
        </div>
        <span className="fine">{nft ? ageLabel(market?.openedAt ?? null) : ''}</span>
      </header>
      {error ? <p className="banner-error">{error}</p> : null}
      <div className="trade-body">
        <div className="trade-main">
          <CandleChart candles={candles} frame={frame} onFrame={setFrame} scale={scale} />
          <section className="feed">
            <div className="feed-tabs">
              {(['trades', 'holders', 'art'] as const).map((item) => (
                <button key={item} type="button" className={tab === item ? 'pill on' : 'pill'} onClick={() => setTab(item)}>
                  {item === 'trades' ? 'Trades' : item === 'holders' ? 'Holders' : 'Artwork'}
                </button>
              ))}
            </div>
            {tab === 'trades' ? (
              <table className="dense compact">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Side</th>
                    <th>{coin?.symbol ?? 'Coins'}</th>
                    <th>Shares</th>
                    <th>Price</th>
                    <th>Trader</th>
                  </tr>
                </thead>
                <tbody>
                  {[...(market?.trades ?? [])].reverse().map((trade, index) => (
                    <tr key={`${trade.timestamp}-${index}`}>
                      <td className="num">{ageLabel(trade.timestamp)}</td>
                      <td className={trade.side === 'buy' ? 'up' : 'down'}>{trade.side}</td>
                      <td className="num">{compactMicros(trade.coinMicros, scale)}</td>
                      <td className="num">{trade.shares.toLocaleString()}</td>
                      <td className="num">{compactMicros(trade.priceMicros, scale)}</td>
                      <td className="num">{shortId(trade.address, 6, 4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {tab === 'holders' ? (
              <table className="dense compact">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Holder</th>
                    <th>Shares</th>
                    <th>%</th>
                  </tr>
                </thead>
                <tbody>
                  {holders.map((holder, index) => (
                    <tr key={holder.address}>
                      <td className="num">{index + 1}</td>
                      <td className="num">{shortId(holder.address, 10, 4)}</td>
                      <td className="num">{holder.shares.toLocaleString()}</td>
                      <td className="num">{holder.pct.toFixed(2)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {tab === 'art' && nft ? (
              <div className="art-detail">
                <ArtThumb imageUrl={nft.imageUrl} name={nft.name} progress={progress} large />
                <div>
                  <h2>{nft.name}</h2>
                  <p>{blurbOf(nft.description) || 'No description'}</p>
                  <p className="fine num">Creator {shortId(nft.creator, 12, 6)}</p>
                  <p className="fine num">{nft.id}</p>
                </div>
              </div>
            ) : null}
          </section>
        </div>
        <aside className="ticket">
          <div className="side-toggle" role="group" aria-label="Order side">
            <button type="button" className={side === 'buy' ? 'buy on' : 'buy'} onClick={() => setSide('buy')}>
              Buy
            </button>
            <button type="button" className={side === 'sell' ? 'sell on' : 'sell'} onClick={() => setSide('sell')}>
              Sell
            </button>
          </div>
          {side === 'buy' ? (
            <div className="presets">
              {QUICK_PRESETS.map((preset) => (
                <button key={preset} type="button" className={buyCoins === String(preset) ? 'pill on' : 'pill'} onClick={() => setBuyCoins(String(preset))}>
                  {preset}
                </button>
              ))}
            </div>
          ) : (
            <div className="presets">
              {SELL_PCTS.map((pct) => (
                <button key={pct} type="button" className={sellPct === pct ? 'pill on' : 'pill'} onClick={() => setSellPct(pct)}>
                  {pct}%
                </button>
              ))}
            </div>
          )}
          {side === 'buy' ? (
            <label className="ticket-field">
              Spend {coin?.symbol ?? ''}
              <input className="num" value={buyCoins} onChange={(event) => setBuyCoins(event.target.value)} inputMode="decimal" data-testid="buy-amount" />
            </label>
          ) : (
            <p className="ticket-field">
              Shares
              <strong className="num">{sellSharesCount.toLocaleString()}</strong>
            </p>
          )}
          <div className="preview-box">
            {side === 'buy' ? (
              <p>
                Est. shares <b className="num">{buyPreview ? buyPreview.sharesOut.toLocaleString() : '—'}</b>
              </p>
            ) : (
              <p>
                Est. {coin?.symbol ?? 'coins'} <b className="num">{sellPreview ? compactMicros(sellPreview.coinMicros, scale) : '—'}</b>
              </p>
            )}
            <p>
              Impact <b className={impact !== null && impact >= 0 ? 'up num' : 'down num'}>{impact === null ? '—' : `${impact >= 0 ? '+' : '−'}${Math.abs(impact).toFixed(2)}%`}</b>
            </p>
          </div>
          <div className="position-card">
            <h3>Your position</h3>
            <p>
              Shares <b className="num">{market?.shareBalance.toLocaleString() ?? '0'}</b>
            </p>
            <p>
              Avg <b className="num">{basis ? compactMicros(basis.avg, scale) : '—'}</b>
            </p>
            <p>
              Value <b className="num">{basis ? compactMicros(basis.value, scale) : '—'}</b>
            </p>
            <p>
              PnL{' '}
              <b className={basis && basis.pnl < 0 ? 'down num' : 'up num'}>
                {basis ? `${basis.pnl >= 0 ? '+' : '−'}${compactMicros(Math.abs(basis.pnl), scale)} (${basis.pnlPct >= 0 ? '+' : '−'}${Math.abs(basis.pnlPct).toFixed(1)}%)` : '—'}
              </b>
            </p>
          </div>
          {side === 'buy' ? (
            <button type="button" className="exec buy" data-testid="buy-submit" disabled={!wallet || busy || !market?.issued} onClick={() => void onBuy()}>
              {busy ? 'Submitting…' : 'Buy'}
            </button>
          ) : (
            <button type="button" className="exec sell" data-testid="sell-submit" disabled={!wallet || busy || sellSharesCount <= 0} onClick={() => void onSell()}>
              {busy ? 'Submitting…' : 'Sell'}
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'up' | 'down' }) {
  return (
    <div className="mini-stat">
      <span>{label}</span>
      <strong className={tone ? `${tone} num` : 'num'}>{value}</strong>
    </div>
  );
}
