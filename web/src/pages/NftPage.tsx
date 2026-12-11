import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { formatWhen, shortId } from '@shared/format';
import { api, type Market, type Nft } from '../api';
import { NftArt } from '../components/NftArt';
import { Note } from '../components/Note';
import { PriceChart } from '../components/PriceChart';
import { formatCoin, formatCoinAmount, readCoinInput, scaleOf } from '../money';
import { useApp } from '../state';

export function NftPage() {
  const { id = '' } = useParams();
  const { port, coin, wallet, refreshKey, bump } = useApp();
  const [nft, setNft] = useState<Nft | null>(null);
  const [market, setMarket] = useState<Market | null>(null);
  const [supply, setSupply] = useState('1000');
  const [buyAmount, setBuyAmount] = useState('5');
  const [sellAmount, setSellAmount] = useState('1');
  const [note, setNote] = useState('');
  const [bad, setBad] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancel = false;
    const address = wallet?.address ?? '';
    async function load() {
      try {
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

  async function onIssue(event: FormEvent) {
    event.preventDefault();
    if (!wallet) return;
    setNote('');
    try {
      if (!/^\d+$/.test(supply) || Number(supply) <= 0) throw new Error('Enter a whole number of shares');
      const next = await api<Market>(port, `/nfts/${id}/shares/issue`, {
        method: 'POST',
        body: JSON.stringify({ supply: Number(supply), privateKey: wallet.privateKey }),
      });
      setMarket(next);
      setBad(false);
      setNote('Shares issued. The market is open.');
      bump();
    } catch (issueError) {
      setBad(true);
      setNote(issueError instanceof Error ? issueError.message : 'Could not issue shares');
    }
  }

  async function onBuy(event: FormEvent) {
    event.preventDefault();
    if (!wallet || !coin) return;
    setNote('');
    try {
      const coinMicros = readCoinInput(buyAmount, coin);
      const next = await api<Market & { sharesOut: number }>(port, `/nfts/${id}/shares/buy`, {
        method: 'POST',
        body: JSON.stringify({ coinMicros, privateKey: wallet.privateKey }),
      });
      setMarket(next);
      setBad(false);
      setNote(`Bought ${next.sharesOut} shares.`);
      bump();
    } catch (buyError) {
      setBad(true);
      setNote(buyError instanceof Error ? buyError.message : 'Buy failed');
    }
  }

  async function onSell(event: FormEvent) {
    event.preventDefault();
    if (!wallet || !coin) return;
    setNote('');
    try {
      if (!/^\d+$/.test(sellAmount) || Number(sellAmount) <= 0) throw new Error('Enter a whole number of shares');
      const next = await api<Market & { coinsOut: number }>(port, `/nfts/${id}/shares/sell`, {
        method: 'POST',
        body: JSON.stringify({ shares: Number(sellAmount), privateKey: wallet.privateKey }),
      });
      setMarket(next);
      setBad(false);
      setNote(coin ? `Sold shares for ${formatCoin(next.coinsOut, coin)}.` : 'Sold shares.');
      bump();
    } catch (sellError) {
      setBad(true);
      setNote(sellError instanceof Error ? sellError.message : 'Sell failed');
    }
  }

  const points =
    market && market.issued
      ? [
          ...(market.openedAt
            ? [{ priceMicros: market.openingPriceMicros, timestamp: market.openedAt }]
            : []),
          ...market.trades.map((trade) => ({ priceMicros: trade.priceMicros, timestamp: trade.timestamp })),
        ]
      : [];

  return (
    <div className="page">
      <p className="back">
        <Link to="/nfts">All NFTs</Link>
      </p>
      {error ? <Note kind="bad" text={error} /> : null}
      {nft ? (
        <>
          <header className="page-head split">
            <div>
              <h1>{nft.name}</h1>
              <p>{nft.description || 'No description'}</p>
              <p className="caption mono">Creator {shortId(nft.creator, 12, 4)}</p>
            </div>
            <NftArt id={nft.id} name={nft.name} imageUrl={nft.imageUrl} />
          </header>
          <section className="card">
            <div className="split-head">
              <h2>Share market</h2>
              <span className="live">Live spot</span>
            </div>
            {market?.issued && coin ? (
              <p className="spot" data-testid="spot-price">
                {formatCoin(market.spotPriceMicros, coin)}
                <small> per share</small>
              </p>
            ) : (
              <p className="spot" data-testid="spot-price">
                Not issued
              </p>
            )}
            {market?.issued && coin ? (
              <p className="caption">
                Reserve {formatCoin(market.coinReserve, coin)} · {market.shareReserve} shares in the pool · you hold{' '}
                {market.shareBalance}
              </p>
            ) : (
              <p className="caption">
                Issue shares once to open the market.
                {coin ? ` Virtual reserve ${formatCoin(coin.virtualLiquidityMicros, coin)}.` : ''}
              </p>
            )}
            {wallet && nft.creator === wallet.address && !market?.issued ? (
              <form onSubmit={(event) => void onIssue(event)} className="inline-form">
                <label htmlFor="share-supply">Share supply</label>
                <input
                  id="share-supply"
                  data-testid="share-supply"
                  value={supply}
                  onChange={(event) => setSupply(event.target.value)}
                />
                <button type="submit" className="primary" data-testid="share-issue">
                  Issue shares
                </button>
              </form>
            ) : null}
            {market?.issued ? (
              <div className="grid-2 tight">
                <form onSubmit={(event) => void onBuy(event)} className="stack-form">
                  <h3>Buy</h3>
                  <label htmlFor="buy-coins">Test coins{coin ? ` (${coin.symbol})` : ''}</label>
                  <input
                    id="buy-coins"
                    data-testid="buy-coins"
                    value={buyAmount}
                    onChange={(event) => setBuyAmount(event.target.value)}
                    inputMode="decimal"
                  />
                  <button type="submit" className="primary" data-testid="buy-shares-button" disabled={!wallet}>
                    Buy shares
                  </button>
                </form>
                <form onSubmit={(event) => void onSell(event)} className="stack-form">
                  <h3>Sell</h3>
                  <label htmlFor="sell-shares">Shares</label>
                  <input
                    id="sell-shares"
                    data-testid="sell-shares"
                    value={sellAmount}
                    onChange={(event) => setSellAmount(event.target.value)}
                    inputMode="numeric"
                  />
                  <button type="submit" className="primary" data-testid="sell-shares-button" disabled={!wallet}>
                    Sell shares
                  </button>
                </form>
              </div>
            ) : null}
            <Note kind={bad ? 'bad' : 'ok'} text={note} />
          </section>
          <div className="grid-2">
            <section className="card">
              <h2>Price</h2>
              {coin ? (
                <PriceChart points={points} scale={scaleOf(coin)} symbol={coin.symbol} />
              ) : (
                <p className="muted">Waiting for coin config.</p>
              )}
            </section>
            <section className="card">
              <h2>Trade history</h2>
              {market && market.trades.length === 0 ? <p className="muted">No trades yet.</p> : null}
              <table data-testid="trade-history">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Side</th>
                    <th>Shares</th>
                    <th>Coins</th>
                    <th>Spot</th>
                  </tr>
                </thead>
                <tbody>
                  {market?.trades
                    .slice()
                    .reverse()
                    .map((trade, index) => (
                      <tr key={`${trade.timestamp}-${index}`}>
                        <td>{formatWhen(trade.timestamp)}</td>
                        <td>{trade.side}</td>
                        <td>{trade.shares}</td>
                        <td>{coin ? formatCoinAmount(trade.coinMicros, coin) : trade.coinMicros}</td>
                        <td>{coin ? formatCoinAmount(trade.priceMicros, coin) : trade.priceMicros}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
