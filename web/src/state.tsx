import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createWallet, walletFromPrivateKey, type WalletAccount } from '@shared/crypto';
import { isNodePort, NODE_PORTS, type NodePort } from '@shared/nodes';
import { api, type AddressInfo, type CoinInfo } from './api';
import { QUICK_PRESETS, type QuickPreset } from './lib/market';

const WALLETS_KEY = 'minerva.wallets.v2';
const WALLET_KEY = 'minerva.wallet.v1';
const NODE_KEY = 'minerva.node.v1';
const QUICK_KEY = 'minerva.quick.v1';

export type Toast = { id: number; kind: 'ok' | 'bad'; text: string };
export type NodeSnap = { port: NodePort; ok: boolean; height: number; peers: number };

type AppContextValue = {
  port: NodePort;
  setPort: (port: NodePort) => void;
  coin: CoinInfo | null;
  coinError: string;
  wallet: WalletAccount | null;
  wallets: WalletAccount[];
  saveWallet: (wallet: WalletAccount) => void;
  selectWallet: (address: string) => void;
  createAndSelect: () => void;
  importWallet: (privateKey: string) => void;
  clearWallet: () => void;
  refreshKey: number;
  bump: () => void;
  quickBuy: QuickPreset;
  setQuickBuy: (size: QuickPreset) => void;
  query: string;
  setQuery: (query: string) => void;
  postOpen: boolean;
  setPostOpen: (open: boolean) => void;
  toasts: Toast[];
  pushToast: (kind: Toast['kind'], text: string) => void;
  dismissToast: (id: number) => void;
  sync: NodeSnap[];
};

const AppContext = createContext<AppContextValue | null>(null);
const funding = new Set<string>();

function readStoredWallet(raw: string | null): WalletAccount | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { privateKey?: string };
    if (!parsed.privateKey) return null;
    return walletFromPrivateKey(parsed.privateKey);
  } catch {
    return null;
  }
}

function loadWallets(): WalletAccount[] {
  try {
    const raw = localStorage.getItem(WALLETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { keys?: string[] };
      const wallets = (parsed.keys ?? [])
        .map((key) => {
          try {
            return walletFromPrivateKey(key);
          } catch {
            return null;
          }
        })
        .filter((item): item is WalletAccount => Boolean(item));
      if (wallets.length > 0) return wallets.slice(0, 8);
    }
  } catch {
    // Storage can be blocked. A wallet is created in memory.
  }
  const legacy = readStoredWallet(localStorage.getItem(WALLET_KEY));
  return legacy ? [legacy] : [];
}

function loadActive(wallets: WalletAccount[]): WalletAccount | null {
  try {
    const raw = localStorage.getItem(WALLETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { active?: string };
      const found = wallets.find((item) => item.address === parsed.active);
      if (found) return found;
    }
  } catch {
    // Fall through to the first saved wallet.
  }
  return wallets[0] ?? null;
}

function persist(wallets: WalletAccount[], active: WalletAccount | null) {
  try {
    localStorage.setItem(
      WALLETS_KEY,
      JSON.stringify({ keys: wallets.map((item) => item.privateKey), active: active?.address ?? '' }),
    );
    if (active) localStorage.setItem(WALLET_KEY, JSON.stringify({ privateKey: active.privateKey }));
    else localStorage.removeItem(WALLET_KEY);
  } catch {
    // The session still keeps the key in memory.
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

function readQuick(): QuickPreset {
  try {
    const saved = Number(localStorage.getItem(QUICK_KEY));
    return QUICK_PRESETS.find((item) => item === saved) ?? 10;
  } catch {
    return 10;
  }
}

export function AppState({ children }: { children: ReactNode }) {
  const initialWallets = useRef<WalletAccount[] | null>(null);
  if (!initialWallets.current) initialWallets.current = loadWallets();
  const [wallets, setWallets] = useState<WalletAccount[]>(initialWallets.current);
  const [wallet, setWallet] = useState<WalletAccount | null>(() => loadActive(initialWallets.current ?? []));
  const [port, setPortState] = useState<NodePort>(readPort);
  const [coin, setCoin] = useState<CoinInfo | null>(null);
  const [coinError, setCoinError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [quickBuy, setQuickBuyState] = useState<QuickPreset>(readQuick);
  const [query, setQuery] = useState('');
  const [postOpen, setPostOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [sync, setSync] = useState<NodeSnap[]>([]);
  const toastSeq = useRef(1);

  const bump = useCallback(() => setRefreshKey((n) => n + 1), []);

  const pushToast = useCallback((kind: Toast['kind'], text: string) => {
    const id = toastSeq.current;
    toastSeq.current += 1;
    setToasts((list) => [...list.slice(-4), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((list) => list.filter((item) => item.id !== id));
  }, []);

  const remember = useCallback((nextWallets: WalletAccount[], active: WalletAccount | null) => {
    persist(nextWallets, active);
    setWallets(nextWallets);
    setWallet(active);
  }, []);

  useEffect(() => {
    if (wallet) return;
    const next = createWallet();
    remember([next], next);
  }, [wallet, remember]);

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

  useEffect(() => {
    if (!wallet || !coin) return;
    const address = wallet.address;
    let cancel = false;
    const timer = window.setInterval(() => {
      void (async () => {
        if (funding.has(address)) return;
        funding.add(address);
        try {
          const info = await api<AddressInfo>(port, `/address/${address}`);
          if (cancel) return;
          if (info.balance > 0) {
            window.clearInterval(timer);
            return;
          }
          if (info.pending.length === 0) {
            await api(port, '/faucet', { method: 'POST', body: JSON.stringify({ address }) });
          }
          await api(port, '/mine', { method: 'POST', body: JSON.stringify({ address }) });
          if (!cancel) {
            bump();
            window.clearInterval(timer);
          }
        } catch {
          // The node may still be booting. The next tick tries again.
        } finally {
          funding.delete(address);
        }
      })();
    }, 1200);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [wallet, coin, port, bump]);

  useEffect(() => {
    let cancel = false;
    async function load() {
      const nodes = await Promise.all(
        NODE_PORTS.map(async (item) => {
          try {
            const health = await api<{ height: number; peerCount?: number }>(item, '/health');
            return { port: item, ok: true, height: health.height, peers: health.peerCount ?? 0 };
          } catch {
            return { port: item, ok: false, height: 0, peers: 0 };
          }
        }),
      );
      if (!cancel) setSync(nodes);
    }
    void load();
    const timer = window.setInterval(() => void load(), 3000);
    return () => {
      cancel = true;
      window.clearInterval(timer);
    };
  }, [refreshKey]);

  const value = useMemo<AppContextValue>(
    () => ({
      port,
      setPort: setPortState,
      coin,
      coinError,
      wallet,
      wallets,
      saveWallet: (next) => {
        const list = [next, ...wallets.filter((item) => item.address !== next.address)].slice(0, 8);
        remember(list, next);
      },
      selectWallet: (address) => {
        const next = wallets.find((item) => item.address === address);
        if (!next) return;
        remember(wallets, next);
      },
      createAndSelect: () => {
        const next = createWallet();
        remember([next, ...wallets].slice(0, 8), next);
        pushToast('ok', 'New test wallet is active.');
      },
      importWallet: (privateKey) => {
        try {
          const next = walletFromPrivateKey(privateKey);
          const list = [next, ...wallets.filter((item) => item.address !== next.address)].slice(0, 8);
          remember(list, next);
          pushToast('ok', 'Test wallet imported.');
        } catch (error) {
          pushToast('bad', error instanceof Error ? error.message : 'Could not import that key');
        }
      },
      clearWallet: () => {
        const rest = wallets.filter((item) => item.address !== wallet?.address);
        remember(rest, rest[0] ?? null);
      },
      refreshKey,
      bump,
      quickBuy,
      setQuickBuy: (size) => {
        setQuickBuyState(size);
        try {
          localStorage.setItem(QUICK_KEY, String(size));
        } catch {
          // The choice still applies until reload.
        }
      },
      query,
      setQuery,
      postOpen,
      setPostOpen,
      toasts,
      pushToast,
      dismissToast,
      sync,
    }),
    [port, coin, coinError, wallet, wallets, remember, refreshKey, bump, quickBuy, query, postOpen, toasts, pushToast, dismissToast, sync],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppState');
  return value;
}
