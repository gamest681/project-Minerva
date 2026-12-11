import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { DEMO_BANNER } from '@shared/nodes';
import { shortId } from '@shared/format';
import { PostModal } from './components/PostModal';
import { api, type AddressInfo } from './api';
import { formatCoinAmount } from './money';
import { QUICK_PRESETS } from './lib/market';
import { ChainPage } from './pages/ChainPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { PortfolioPage } from './pages/PortfolioPage';
import { ShopListPage } from './pages/ShopListPage';
import { ShopPage } from './pages/ShopPage';
import { TradePage } from './pages/TradePage';
import { TrenchesPage } from './pages/TrenchesPage';
import { useApp } from './state';

function Mark() {
  return (
    <svg className="mark" viewBox="0 0 16 16" aria-hidden="true">
      <rect width="16" height="16" rx="3" fill="#3b82f6" />
      <path d="M3 12 V4 H5.2 L8 8.4 10.8 4 H13 V12 H11.2 V6.7 L8.6 10.6 H7.4 L4.8 6.7 V12 Z" fill="#06070a" />
    </svg>
  );
}

function WalletPill() {
  const { wallet, wallets, coin, port, refreshKey, selectWallet, createAndSelect, importWallet, pushToast, bump } = useApp();
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<AddressInfo | null>(null);
  const [keyText, setKeyText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!wallet) return;
    let cancel = false;
    const address = wallet.address;
    async function load() {
      try {
        const next = await api<AddressInfo>(port, `/address/${address}`);
        if (!cancel) setInfo(next);
      } catch {
        if (!cancel) setInfo(null);
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [wallet, port, refreshKey]);

  async function onFaucet() {
    if (!wallet) return;
    setBusy(true);
    try {
      await api(port, '/faucet', { method: 'POST', body: JSON.stringify({ address: wallet.address }) });
      await api(port, '/mine', { method: 'POST', body: JSON.stringify({ address: wallet.address }) });
      pushToast('ok', 'Faucet drip is in a block.');
      bump();
    } catch (error) {
      pushToast('bad', error instanceof Error ? error.message : 'Faucet failed');
    } finally {
      setBusy(false);
    }
  }

  const balance = info && coin ? formatCoinAmount(info.balance, coin) : '…';

  return (
    <div className="wallet-pill">
      <button type="button" className="pill-main" onClick={() => setOpen((value) => !value)} data-testid="wallet-pill">
        <span className="dot on" />
        <span className="num">{wallet ? balance : '…'}</span>
        <span className="sym">{coin?.symbol ?? ''}</span>
        <span className="addr num">{wallet ? shortId(wallet.address, 4, 4) : ''}</span>
      </button>
      <button type="button" className="faucet" data-testid="faucet-button" disabled={!wallet || busy} onClick={() => void onFaucet()}>
        + Faucet
      </button>
      {open ? (
        <div className="wallet-menu">
          {wallets.map((item) => (
            <button
              key={item.address}
              type="button"
              className={item.address === wallet?.address ? 'menu-item on' : 'menu-item'}
              onClick={() => {
                selectWallet(item.address);
                setOpen(false);
              }}
            >
              <span className="num">{shortId(item.address, 8, 4)}</span>
            </button>
          ))}
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              createAndSelect();
              setOpen(false);
            }}
          >
            New wallet
          </button>
          <form
            className="menu-import"
            onSubmit={(event) => {
              event.preventDefault();
              importWallet(keyText);
              setKeyText('');
              setOpen(false);
            }}
          >
            <input value={keyText} onChange={(event) => setKeyText(event.target.value)} placeholder="Import private key" className="num" />
          </form>
        </div>
      ) : null}
    </div>
  );
}

function Shell() {
  const { coin, quickBuy, setQuickBuy, query, setQuery, postOpen, setPostOpen, sync, toasts, dismissToast } = useApp();
  const location = useLocation();
  const online = sync.filter((node) => node.ok);
  const sameHeight = online.length > 0 && online.every((node) => node.height === online[0]?.height);
  const live = online.length === 3 && sameHeight;

  useEffect(() => {
    const titles: Record<string, string> = {
      '/': 'Trenches',
      '/discover': 'Discover',
      '/portfolio': 'Portfolio',
      '/chain': 'Chain',
    };
    const known = titles[location.pathname];
    const title = known ?? (location.pathname.startsWith('/nfts/') ? 'Trade' : 'Minerva');
    document.title = `${title} · Minerva`;
  }, [location.pathname]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setPostOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setPostOpen]);

  return (
    <div className="shell">
      <header className="topbar">
        <NavLink to="/" className="brand" end>
          <Mark />
          <span>MINERVA</span>
        </NavLink>
        <span className="testnet" title={DEMO_BANNER}>
          TESTNET
        </span>
        <nav className="nav">
          <NavLink to="/" end>
            Trenches
          </NavLink>
          <NavLink to="/discover">Discover</NavLink>
          <NavLink to="/portfolio">Portfolio</NavLink>
          <NavLink to="/chain">Chain</NavLink>
        </nav>
        <label className="search">
          <span className="sr">Search</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search NFTs or $TICKER..."
            data-testid="search"
          />
        </label>
        <div className="presets" role="group" aria-label="Quick buy size">
          {QUICK_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              className={preset === quickBuy ? 'pill on' : 'pill'}
              onClick={() => setQuickBuy(preset)}
            >
              <span className="num">{preset}</span>
            </button>
          ))}
          <span className="sym">{coin?.symbol ?? ''}</span>
        </div>
        <button type="button" className="primary post" data-testid="post-nft" onClick={() => setPostOpen(true)}>
          + Post NFT
        </button>
        <WalletPill />
        <div className={live ? 'sync live' : 'sync'} title="Three peer nodes">
          <span className={live ? 'dot on' : 'dot wait'} />
          <span className="num">
            {online.length}/3 · h {online[0]?.height ?? 0}
          </span>
        </div>
      </header>
      <main className="stage">
        <Routes>
          <Route path="/" element={<TrenchesPage />} />
          <Route path="/discover" element={<DiscoverPage />} />
          <Route path="/portfolio" element={<PortfolioPage />} />
          <Route path="/chain" element={<ChainPage />} />
          <Route path="/nfts/:id" element={<TradePage />} />
          <Route path="/nfts" element={<Navigate to="/" replace />} />
          <Route path="/explorer" element={<Navigate to="/chain" replace />} />
          <Route path="/shops" element={<ShopListPage />} />
          <Route path="/shops/:id" element={<ShopPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <footer className="fineprint" data-testid="banner">
        {DEMO_BANNER}
      </footer>
      {postOpen ? <PostModal onClose={() => setPostOpen(false)} /> : null}
      <div className="toasts" aria-live="polite">
        {toasts.map((toast) => (
          <button key={toast.id} type="button" className={toast.kind === 'bad' ? 'toast bad' : 'toast'} onClick={() => dismissToast(toast.id)}>
            {toast.text}
          </button>
        ))}
      </div>
    </div>
  );
}

export function App() {
  return <Shell />;
}
