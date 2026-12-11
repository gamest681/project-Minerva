import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { shortId } from '@shared/format';
import { api } from '../api';
import { ArtThumb } from '../components/Art';
import { useBoard } from '../lib/board';
import { compactMicros, costBasis } from '../lib/market';
import { sellShares } from '../lib/trade';
import { useApp } from '../state';

export function PortfolioPage() {
  const { port, coin, wallet, wallets, selectWallet, createAndSelect, importWallet, pushToast, bump } = useApp();
  const { rows } = useBoard();
  const navigate = useNavigate();
  const [importOpen, setImportOpen] = useState(false);
  const [keyText, setKeyText] = useState('');
  const [busy, setBusy] = useState('');
  const scale = coin?.microsPerCoin ?? 1_000_000;
  const held = rows.filter((row) => row.market.shareBalance > 0);

  async function onFaucet() {
    if (!wallet) return;
    setBusy('faucet');
    try {
      await api(port, '/faucet', { method: 'POST', body: JSON.stringify({ address: wallet.address }) });
      await api(port, '/mine', { method: 'POST', body: JSON.stringify({ address: wallet.address }) });
      pushToast('ok', 'Faucet drip is in a block.');
      bump();
    } catch (error) {
      pushToast('bad', error instanceof Error ? error.message : 'Faucet failed');
    } finally {
      setBusy('');
    }
  }

  async function onSell(nftId: string, name: string, shares: number) {
    if (!wallet || shares <= 0) return;
    setBusy(nftId);
    try {
      const result = await sellShares(port, nftId, wallet.privateKey, shares);
      pushToast('ok', `Sold ${shares.toLocaleString()} ${name} shares${coin ? ` for ${compactMicros(result.coinsOut, scale)} ${coin.symbol}` : ''}.`);
      bump();
    } catch (error) {
      pushToast('bad', error instanceof Error ? error.message : 'Sell failed');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="page-scroll" data-testid="portfolio">
      <section className="panel">
        <header className="panel-head">
          <h2>Wallets</h2>
          <div className="row">
            <button type="button" className="ghost" onClick={createAndSelect}>
              New wallet
            </button>
            <button type="button" className="ghost" onClick={() => setImportOpen((open) => !open)}>
              Import
            </button>
            <button type="button" className="primary" disabled={!wallet || busy === 'faucet'} onClick={() => void onFaucet()}>
              + Faucet
            </button>
          </div>
        </header>
        <div className="wallet-list">
          {wallets.map((item) => (
            <button
              key={item.address}
              type="button"
              className={item.address === wallet?.address ? 'wallet-row on' : 'wallet-row'}
              onClick={() => selectWallet(item.address)}
            >
              <span className="num">{shortId(item.address, 10, 6)}</span>
              {item.address === wallet?.address ? <span className="tag">Active</span> : null}
            </button>
          ))}
        </div>
        {importOpen ? (
          <form
            className="import-row"
            onSubmit={(event) => {
              event.preventDefault();
              importWallet(keyText);
              setKeyText('');
              setImportOpen(false);
            }}
          >
            <input value={keyText} onChange={(event) => setKeyText(event.target.value)} placeholder="Private key hex" className="num" />
            <button type="submit" className="primary">
              Use key
            </button>
          </form>
        ) : null}
        {wallet ? <p className="fine">Active key stays in this browser. Test coins only.</p> : null}
      </section>
      <section className="panel">
        <header className="panel-head">
          <h2>Share positions</h2>
          <span className="num">{held.length}</span>
        </header>
        {held.length === 0 ? <p className="empty">No open share positions in this wallet.</p> : null}
        <div className="pos-list">
          {held.map((row) => {
            const basis = costBasis(row.market.trades, wallet?.address ?? '', row.market.spotPriceMicros, row.market.shareBalance);
            return (
              <article key={row.nft.id} className="pos">
                <button type="button" className="pos-main" onClick={() => navigate(`/nfts/${row.nft.id}`)}>
                  <ArtThumb imageUrl={row.nft.imageUrl} name={row.nft.name} progress={row.progress} />
                  <div>
                    <strong>{row.nft.name}</strong>
                    <span className="ticker">${row.ticker}</span>
                    <p className="tcard-meta">
                      <span className="num">{row.market.shareBalance.toLocaleString()} shares</span>
                      <span className="num">value {compactMicros(basis.value, scale)}</span>
                    </p>
                  </div>
                </button>
                <div className="pos-pnl">
                  <span>PnL</span>
                  <b className={basis.pnl >= 0 ? 'up num' : 'down num'}>
                    {basis.pnl >= 0 ? '+' : '−'}
                    {compactMicros(Math.abs(basis.pnl), scale)} ({basis.pnlPct >= 0 ? '+' : '−'}
                    {Math.abs(basis.pnlPct).toFixed(1)}%)
                  </b>
                  <button
                    type="button"
                    className="qsell"
                    disabled={busy === row.nft.id}
                    onClick={() => void onSell(row.nft.id, row.nft.name, row.market.shareBalance)}
                  >
                    {busy === row.nft.id ? 'Selling…' : 'Sell 100%'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
