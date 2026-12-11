import { useEffect, useState, type FormEvent } from 'react';
import { createWallet, signNodeTransfer, walletFromPrivateKey } from '@shared/crypto';
import { shortId } from '@shared/format';
import { api, type AddressInfo, type Block } from '../api';
import { Note } from '../components/Note';
import { formatCoin, readCoinInput } from '../money';
import { useApp } from '../state';

type NoteState = { kind: 'ok' | 'bad'; text: string };

export function WalletPage() {
  const { port, coin, coinError, wallet, saveWallet, clearWallet, refreshKey, bump } = useApp();
  const [info, setInfo] = useState<AddressInfo | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [keyText, setKeyText] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState('');
  const [faucetNote, setFaucetNote] = useState<NoteState>({ kind: 'ok', text: '' });
  const [sendNote, setSendNote] = useState<NoteState>({ kind: 'ok', text: '' });
  const [mineNote, setMineNote] = useState<NoteState>({ kind: 'ok', text: '' });
  const [walletNote, setWalletNote] = useState<NoteState>({ kind: 'ok', text: '' });

  useEffect(() => {
    if (!wallet) {
      setInfo(null);
      return;
    }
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
    const timer = setInterval(() => void load(), 4000);
    return () => {
      cancel = true;
      clearInterval(timer);
    };
  }, [wallet, port, refreshKey]);

  function replaceWallet(next: ReturnType<typeof createWallet>) {
    saveWallet(next);
    setConfirmReplace(false);
    setImportOpen(false);
    setKeyText('');
    setWalletNote({ kind: 'ok', text: 'Test wallet saved in this browser.' });
    bump();
  }

  function onCreate() {
    if (wallet) {
      setConfirmReplace(true);
      return;
    }
    replaceWallet(createWallet());
  }

  function onImport(event: FormEvent) {
    event.preventDefault();
    try {
      replaceWallet(walletFromPrivateKey(keyText));
    } catch (error) {
      setWalletNote({ kind: 'bad', text: error instanceof Error ? error.message : 'Could not import that key' });
    }
  }

  async function onFaucet() {
    if (!wallet) return;
    setBusy('faucet');
    setFaucetNote({ kind: 'ok', text: '' });
    try {
      await api(port, '/faucet', {
        method: 'POST',
        body: JSON.stringify({ address: wallet.address }),
      });
      setFaucetNote({ kind: 'ok', text: 'Drip is waiting in the mempool. Mine a block to receive the test coins.' });
      bump();
    } catch (error) {
      setFaucetNote({ kind: 'bad', text: error instanceof Error ? error.message : 'Faucet failed' });
    } finally {
      setBusy('');
    }
  }

  async function onSend(event: FormEvent) {
    event.preventDefault();
    if (!wallet || !coin) return;
    setBusy('send');
    setSendNote({ kind: 'ok', text: '' });
    try {
      const micros = readCoinInput(amount, coin);
      if (micros <= 0) throw new Error('Enter an amount greater than zero');
      const account = await api<{ nonce: number }>(port, `/balance/${wallet.address}`);
      const tx = signNodeTransfer(
        {
          from: wallet.address,
          to: to.trim(),
          amount: micros,
          nonce: account.nonce,
          timestamp: Date.now(),
          publicKey: wallet.publicKey,
        },
        wallet.privateKey,
      );
      await api(port, '/tx', { method: 'POST', body: JSON.stringify(tx) });
      setSendNote({ kind: 'ok', text: 'Transfer is waiting in the mempool. Mine a block to confirm it.' });
      setAmount('');
      bump();
    } catch (error) {
      setSendNote({ kind: 'bad', text: error instanceof Error ? error.message : 'Send failed' });
    } finally {
      setBusy('');
    }
  }

  async function onMine() {
    if (!wallet) return;
    setBusy('mine');
    setMineNote({ kind: 'ok', text: '' });
    try {
      const result = await api<{ block: Block }>(port, '/mine', {
        method: 'POST',
        body: JSON.stringify({ address: wallet.address }),
      });
      const reward = coin ? formatCoin(result.block.reward, coin) : 'the block reward';
      setMineNote({
        kind: 'ok',
        text: `Mined block #${result.block.index}. Block reward ${reward}.`,
      });
      setSendNote((current) => (current.kind === 'ok' ? { kind: 'ok', text: '' } : current));
      bump();
    } catch (error) {
      setMineNote({ kind: 'bad', text: error instanceof Error ? error.message : 'Mining failed' });
    } finally {
      setBusy('');
    }
  }

  const balanceText = !wallet ? '—' : !coin || !info ? '…' : formatCoin(info.balance, coin);

  return (
    <div className="page">
      <header className="page-head">
        <h1>Wallet</h1>
        <p>Create or import a test wallet. Request test coins, send them, or mine a block on node {port}.</p>
      </header>
      {coinError ? <Note kind="bad" text={coinError} /> : null}
      <div className="grid-2">
        <section className="card">
          <h2>This browser</h2>
          {wallet ? (
            <>
              <p className="balance" data-testid="balance">
                {balanceText}
              </p>
              <p className="caption">{coin ? `${coin.name} · test coins` : 'Test coins'}</p>
              <label htmlFor="wallet-address">Address</label>
              <input id="wallet-address" className="mono" data-testid="wallet-address" readOnly value={wallet.address} />
              <label htmlFor="wallet-private">Test private key</label>
              <input id="wallet-private" className="mono" data-testid="wallet-private" readOnly value={wallet.privateKey} />
              <p className="caption">Anyone with this key controls the test wallet. It stays in this browser.</p>
              <div className="row">
                <button type="button" className="ghost" onClick={onCreate}>
                  New wallet
                </button>
                <button type="button" className="ghost" onClick={() => clearWallet()}>
                  Forget
                </button>
              </div>
              {confirmReplace ? (
                <div className="confirm">
                  <p>Replacing this wallet removes its key from the browser. Copy the test private key first.</p>
                  <div className="row">
                    <button type="button" className="primary" data-testid="wallet-replace" onClick={() => replaceWallet(createWallet())}>
                      Replace
                    </button>
                    <button type="button" className="ghost" onClick={() => setConfirmReplace(false)}>
                      Keep
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <>
              <p className="lede-sm">No test wallet in this browser yet.</p>
              <div className="row">
                <button type="button" className="primary" data-testid="wallet-create" onClick={onCreate}>
                  Create wallet
                </button>
                <button type="button" className="ghost" data-testid="wallet-import-toggle" onClick={() => setImportOpen((open) => !open)}>
                  Import
                </button>
              </div>
            </>
          )}
          {importOpen || !wallet ? (
            <form onSubmit={onImport} className="stack-form">
              <label htmlFor="import-key">Import a test private key</label>
              <textarea
                id="import-key"
                data-testid="wallet-import-key"
                value={keyText}
                onChange={(event) => setKeyText(event.target.value)}
                rows={3}
                spellCheck={false}
                placeholder="64 hex characters"
              />
              <button type="submit" className="primary" data-testid="wallet-import-submit">
                Import wallet
              </button>
            </form>
          ) : null}
          <Note kind={walletNote.kind} text={walletNote.text} />
          {info && info.pending.length > 0 ? (
            <p className="caption">{info.pending.length} transfer waiting in the mempool.</p>
          ) : null}
        </section>
        <div className="stack">
          <section className="card">
            <h2>Faucet</h2>
            <p className="caption">
              {coin
                ? `${formatCoin(coin.faucetDripMicros, coin)} per address, once every ${Math.round(coin.faucetCooldownMs / 1000)} seconds.`
                : 'A public test drip for this address.'}
            </p>
            {coin ? <p className="mono caption">Faucet {shortId(coin.faucetAddress, 12, 6)}</p> : null}
            <button type="button" className="primary" data-testid="faucet-button" disabled={!wallet || busy === 'faucet'} onClick={() => void onFaucet()}>
              {busy === 'faucet' ? 'Requesting…' : 'Request test coins'}
            </button>
            <Note kind={faucetNote.kind} text={faucetNote.text} testId="faucet-msg" />
          </section>
          <section className="card">
            <h2>Send</h2>
            <form onSubmit={(event) => void onSend(event)} className="stack-form">
              <label htmlFor="send-to">To address</label>
              <input id="send-to" data-testid="send-to" value={to} onChange={(event) => setTo(event.target.value)} spellCheck={false} />
              <label htmlFor="send-amount">Amount{coin ? ` (${coin.symbol})` : ''}</label>
              <input
                id="send-amount"
                data-testid="send-amount"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                inputMode="decimal"
                placeholder="0.00"
              />
              <button type="submit" className="primary" data-testid="send-button" disabled={!wallet || busy === 'send'}>
                {busy === 'send' ? 'Sending…' : 'Send'}
              </button>
            </form>
            <Note kind={sendNote.kind} text={sendNote.text} />
          </section>
          <section className="card">
            <h2>Mine</h2>
            <p className="caption">
              {coin
                ? `Mine one block on node ${port}. The block reward is ${formatCoin(coin.blockRewardMicros, coin)}.`
                : `Mine one block on node ${port}.`}
            </p>
            <button type="button" className="primary" data-testid="mine-button" disabled={!wallet || busy === 'mine'} onClick={() => void onMine()}>
              {busy === 'mine' ? 'Mining…' : 'Mine one block'}
            </button>
            <Note kind={mineNote.kind} text={mineNote.text} />
          </section>
        </div>
      </div>
    </div>
  );
}
