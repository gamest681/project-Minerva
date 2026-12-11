import { useMemo, useState } from 'react';
import { ART_STYLES, ArtThumb, artUrl, type ArtStyle } from './Art';
import { SHARE_SUPPLY } from '../lib/market';
import { buyShares, issueShares, mintNft } from '../lib/trade';
import { useApp } from '../state';

function randomSeed(): string {
  return `s${Math.floor(Math.random() * 1_000_000).toString(36)}${Date.now().toString(36).slice(-3)}`;
}

async function fileToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const max = 256;
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not read that image');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let quality = 0.72;
  let url = canvas.toDataURL('image/jpeg', quality);
  while (url.length > 140_000 && quality > 0.35) {
    quality -= 0.08;
    url = canvas.toDataURL('image/jpeg', quality);
  }
  if (url.length > 170_000) throw new Error('Image is still too large after compression');
  return url;
}

export function PostModal({ onClose }: { onClose: () => void }) {
  const { port, wallet, coin, bump, pushToast } = useApp();
  const [name, setName] = useState('');
  const [ticker, setTicker] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<'gen' | 'url' | 'file'>('gen');
  const [style, setStyle] = useState<ArtStyle>('nebula');
  const [seed, setSeed] = useState(() => randomSeed());
  const [imageUrl, setImageUrl] = useState('');
  const [dataUrl, setDataUrl] = useState('');
  const [devBuy, setDevBuy] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => (mode === 'url' ? imageUrl : mode === 'file' ? dataUrl : artUrl(style, seed)), [mode, imageUrl, dataUrl, style, seed]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      setDataUrl(await fileToDataUrl(file));
      setMode('file');
    } catch (error) {
      pushToast('bad', error instanceof Error ? error.message : 'Could not read that image');
    }
  }

  async function onSubmit() {
    if (!wallet || !coin) return;
    const cleanName = name.trim();
    const cleanTicker = ticker.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanName.length < 1 || cleanName.length > 60) {
      pushToast('bad', 'Name must be 1–60 characters');
      return;
    }
    if (!/^[A-Z0-9]{2,8}$/.test(cleanTicker)) {
      pushToast('bad', 'Ticker must be 2–8 letters or numbers');
      return;
    }
    const blurb = description.trim();
    const stored = blurb ? `$${cleanTicker} ${blurb}` : `$${cleanTicker}`;
    if (stored.length > 280) {
      pushToast('bad', 'Description is too long');
      return;
    }
    const picture = mode === 'url' ? imageUrl.trim() : mode === 'file' ? dataUrl : artUrl(style, seed);
    if (mode === 'url' && picture && !/^https?:\/\//.test(picture)) {
      pushToast('bad', 'Image URL must start with http:// or https://');
      return;
    }
    let devMicros = 0;
    if (devBuy.trim()) {
      if (!/^\d+(\.\d{1,6})?$/.test(devBuy.trim())) {
        pushToast('bad', 'Dev buy must be a coin amount');
        return;
      }
      devMicros = Math.round(Number(devBuy) * coin.microsPerCoin);
      if (!Number.isSafeInteger(devMicros) || devMicros < 0) {
        pushToast('bad', 'Dev buy amount is too large');
        return;
      }
    }
    setBusy(true);
    try {
      const minted = await mintNft(port, wallet.privateKey, { name: cleanName, description: stored, imageUrl: picture });
      await issueShares(port, minted.id, wallet.privateKey, SHARE_SUPPLY);
      if (devMicros > 0) await buyShares(port, minted.id, wallet.privateKey, devMicros);
      pushToast('ok', `Posted ${cleanName}. It is at the top of Fresh Drops.`);
      bump();
      onClose();
    } catch (error) {
      pushToast('bad', error instanceof Error ? error.message : 'Could not post this NFT');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-back" role="presentation" onMouseDown={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="post-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <h2 id="post-title">Post NFT</h2>
          <button type="button" className="ghost" onClick={onClose} aria-label="Close">
            Close
          </button>
        </header>
        <div className="modal-grid">
          <label>
            Name
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} data-testid="post-name" />
          </label>
          <label>
            $TICKER
            <input
              value={ticker}
              onChange={(event) => setTicker(event.target.value.toUpperCase())}
              maxLength={8}
              data-testid="post-ticker"
              className="num"
            />
          </label>
          <label className="span-2">
            Description
            <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={240} rows={3} />
          </label>
          <div className="span-2">
            <div className="pills" role="group" aria-label="Artwork source">
              <button type="button" className={mode === 'gen' ? 'pill on' : 'pill'} onClick={() => setMode('gen')}>
                Generative
              </button>
              <button type="button" className={mode === 'url' ? 'pill on' : 'pill'} onClick={() => setMode('url')}>
                Image URL
              </button>
              <button type="button" className={mode === 'file' ? 'pill on' : 'pill'} onClick={() => setMode('file')}>
                Upload
              </button>
            </div>
            {mode === 'gen' ? (
              <>
                <div className="style-grid">
                  {ART_STYLES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={item === style ? 'style-pick on' : 'style-pick'}
                      onClick={() => setStyle(item)}
                      aria-label={item}
                    >
                      <ArtThumb imageUrl={artUrl(item, seed)} name={item} />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    const next = ART_STYLES[Math.floor(Math.random() * ART_STYLES.length)] ?? 'nebula';
                    setStyle(next);
                    setSeed(randomSeed());
                  }}
                >
                  Randomize
                </button>
              </>
            ) : null}
            {mode === 'url' ? (
              <input
                value={imageUrl}
                placeholder="https://"
                onChange={(event) => setImageUrl(event.target.value)}
                data-testid="post-image-url"
              />
            ) : null}
            {mode === 'file' ? (
              <input
                type="file"
                accept="image/*"
                data-testid="post-file"
                onChange={(event) => void onFile(event.target.files?.[0])}
              />
            ) : null}
          </div>
          <label>
            Dev buy
            <input
              value={devBuy}
              inputMode="decimal"
              placeholder="0"
              className="num"
              onChange={(event) => setDevBuy(event.target.value)}
              data-testid="post-dev-buy"
            />
          </label>
          <div className="post-preview">
            <ArtThumb imageUrl={preview} name={name || ticker || 'NFT'} large />
            <div>
              <strong>{name || 'Untitled'}</strong>
              <p className="ticker">{ticker ? `$${ticker.replace(/[^A-Z0-9]/g, '')}` : '$'}</p>
              <p className="muted">{coin ? `Optional first buy in ${coin.symbol}` : 'Optional first buy'}</p>
            </div>
          </div>
        </div>
        <footer className="modal-foot">
          <button type="button" className="primary" data-testid="post-submit" disabled={busy || !wallet} onClick={() => void onSubmit()}>
            {busy ? 'Posting…' : 'Mint & launch'}
          </button>
        </footer>
      </div>
    </div>
  );
}
