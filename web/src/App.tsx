import { useEffect } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { DEMO_BANNER, NODE_PORTS } from '@shared/nodes';
import { ExplorerPage } from './pages/ExplorerPage';
import { NftListPage } from './pages/NftListPage';
import { NftPage } from './pages/NftPage';
import { ShopListPage } from './pages/ShopListPage';
import { ShopPage } from './pages/ShopPage';
import { WalletPage } from './pages/WalletPage';
import { useApp } from './state';

function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="10" fill="#e0b15a" />
      <circle cx="12" cy="14" r="3.1" fill="#1a160c" />
      <circle cx="20" cy="14" r="3.1" fill="#1a160c" />
      <circle cx="12.7" cy="14" r="1.1" fill="#e0b15a" />
      <circle cx="20.7" cy="14" r="1.1" fill="#e0b15a" />
      <path d="M16 17.2 13.4 22h5.2z" fill="#1a160c" />
    </svg>
  );
}

function Shell() {
  const { port, setPort, coin } = useApp();
  const location = useLocation();

  useEffect(() => {
    const titles: Record<string, string> = {
      '/': 'Wallet',
      '/explorer': 'Explorer',
      '/nfts': 'NFTs',
      '/shops': 'Shops',
    };
    const known = titles[location.pathname];
    const title = known ?? (location.pathname.startsWith('/nfts/') ? 'NFT' : location.pathname.startsWith('/shops/') ? 'Shop' : 'Minerva');
    document.title = `${title} · Minerva`;
  }, [location.pathname]);

  return (
    <div className="app">
      <div className="top">
        <p className="banner" data-testid="banner">
          {DEMO_BANNER}
        </p>
        <header className="header">
          <NavLink to="/" className="brand" end>
            <Mark />
            <span>
              <strong>Minerva</strong>
              <small>test network</small>
            </span>
          </NavLink>
          <nav className="nav">
            <NavLink to="/" end>
              Wallet
            </NavLink>
            <NavLink to="/explorer">Explorer</NavLink>
            <NavLink to="/nfts">NFTs</NavLink>
            <NavLink to="/shops">Shops</NavLink>
          </nav>
          <div className="header-side">
            {coin ? <span className="symbol-pill">{coin.symbol}</span> : <span className="symbol-pill">…</span>}
            <div className="node-pills" role="group" aria-label="Active node">
              {NODE_PORTS.map((item) => (
                <button
                  key={item}
                  type="button"
                  className={item === port ? 'pill on' : 'pill'}
                  aria-pressed={item === port}
                  onClick={() => setPort(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        </header>
      </div>
      <main className="main">
        <Routes>
          <Route path="/" element={<WalletPage />} />
          <Route path="/explorer" element={<ExplorerPage />} />
          <Route path="/nfts" element={<NftListPage />} />
          <Route path="/nfts/:id" element={<NftPage />} />
          <Route path="/shops" element={<ShopListPage />} />
          <Route path="/shops/:id" element={<ShopPage />} />
          <Route path="*" element={<WalletPage />} />
        </Routes>
      </main>
      <footer className="footer">{DEMO_BANNER}</footer>
    </div>
  );
}

export function App() {
  return <Shell />;
}
