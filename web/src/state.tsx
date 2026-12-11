import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { walletFromPrivateKey, type WalletAccount } from '@shared/crypto';
import { isNodePort, type NodePort } from '@shared/nodes';
import { api, type CoinInfo } from './api';

const WALLET_KEY = 'minerva.wallet.v1';
const NODE_KEY = 'minerva.node.v1';

type AppContextValue = {
  port: NodePort;
  setPort: (port: NodePort) => void;
  coin: CoinInfo | null;
  coinError: string;
  wallet: WalletAccount | null;
  saveWallet: (wallet: WalletAccount) => void;
  clearWallet: () => void;
  refreshKey: number;
  bump: () => void;
};

const AppContext = createContext<AppContextValue | null>(null);

function readWallet(): WalletAccount | null {
  try {
    const raw = localStorage.getItem(WALLET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { privateKey?: string };
    if (!parsed.privateKey) return null;
    return walletFromPrivateKey(parsed.privateKey);
  } catch {
    return null;
  }
}

function readPort(): NodePort {
  try {
    const saved = Number(sessionStorage.getItem(NODE_KEY));
    return isNodePort(saved) ? saved : 3001;
  } catch {
    return 3001;
  }
}

export function AppState({ children }: { children: ReactNode }) {
  const [port, setPortState] = useState<NodePort>(readPort);
  const [coin, setCoin] = useState<CoinInfo | null>(null);
  const [coinError, setCoinError] = useState('');
  const [wallet, setWallet] = useState<WalletAccount | null>(readWallet);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    try {
      sessionStorage.setItem(NODE_KEY, String(port));
    } catch {
      // Session storage can be unavailable. The selection still works for this view.
    }
  }, [port]);

  useEffect(() => {
    let cancel = false;
    api<CoinInfo>(port, '/config')
      .then((next) => {
        if (cancel) return;
        setCoin(next);
        setCoinError('');
      })
      .catch((error: unknown) => {
        if (cancel) return;
        setCoin(null);
        setCoinError(error instanceof Error ? error.message : 'Node is not responding');
      });
    return () => {
      cancel = true;
    };
  }, [port, refreshKey]);

  const value = useMemo<AppContextValue>(
    () => ({
      port,
      setPort: setPortState,
      coin,
      coinError,
      wallet,
      saveWallet: (next) => {
        localStorage.setItem(WALLET_KEY, JSON.stringify({ privateKey: next.privateKey }));
        setWallet(next);
      },
      clearWallet: () => {
        localStorage.removeItem(WALLET_KEY);
        setWallet(null);
      },
      refreshKey,
      bump: () => setRefreshKey((n) => n + 1),
    }),
    [port, coin, coinError, wallet, refreshKey],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppState');
  return value;
}
