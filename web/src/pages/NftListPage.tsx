import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, type Nft } from '../api';
import { NftArt } from '../components/NftArt';
import { Note } from '../components/Note';
import { useApp } from '../state';

export function NftListPage() {
  const { port, wallet, bump, refreshKey } = useApp();
  const [nfts, setNfts] = useState<Nft[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [bad, setBad] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancel = false;
    api<{ nfts: Nft[] }>(port, '/nfts')
      .then((body) => {
        if (!cancel) {
          setNfts(body.nfts);
          setError('');
        }
      })
      .catch((loadError: unknown) => {
        if (!cancel) setError(loadError instanceof Error ? loadError.message : 'Could not load NFTs');
      });
    return () => {
      cancel = true;
    };
  }, [port, refreshKey]);

  async function onMint(event: FormEvent) {
    event.preventDefault();
    if (!wallet) {
      setBad(true);
      setNote('Create a test wallet before minting.');
      return;
    }
    setBusy(true);
    setNote('');
    try {
      const nft = await api<Nft>(port, '/nft/mint', {
        method: 'POST',
        body: JSON.stringify({ name, description, imageUrl, privateKey: wallet.privateKey }),
      });
      setName('');
      setDescription('');
      setImageUrl('');
      setBad(false);
      setNote(`Minted ${nft.name}.`);
      bump();
    } catch (mintError) {
      setBad(true);
      setNote(mintError instanceof Error ? mintError.message : 'Mint failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>NFTs</h1>
        <p>Mint an NFT from node {port}. Your wallet signs the transaction, the node mines it into a block, and the other nodes copy the chain.</p>
      </header>
      {error ? <Note kind="bad" text={error} /> : null}
      <section className="card">
        <h2>Mint</h2>
        <form onSubmit={(event) => void onMint(event)} className="form-grid">
          <div>
            <label htmlFor="nft-name">Name</label>
            <input id="nft-name" data-testid="nft-name" value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div>
            <label htmlFor="nft-image">Image URL</label>
            <input
              id="nft-image"
              data-testid="nft-image"
              value={imageUrl}
              onChange={(event) => setImageUrl(event.target.value)}
              placeholder="https://"
            />
          </div>
          <div className="span-2">
            <label htmlFor="nft-description">Description</label>
            <input
              id="nft-description"
              data-testid="nft-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <button type="submit" className="primary" data-testid="nft-mint" disabled={busy}>
            {busy ? 'Minting…' : 'Mint NFT'}
          </button>
        </form>
        <Note kind={bad ? 'bad' : 'ok'} text={note} />
      </section>
      {nfts.length === 0 ? <p className="muted">No NFTs on the chain yet.</p> : null}
      <div className="cards">
        {nfts.map((nft) => (
          <Link key={nft.id} to={`/nfts/${nft.id}`} className="nft-card" data-testid="nft-card">
            <NftArt id={nft.id} name={nft.name} imageUrl={nft.imageUrl} />
            <h3>{nft.name}</h3>
            <p>{nft.description || 'No description'}</p>
            <span>{nft.shareSupply ? `${nft.shareSupply} shares issued` : 'Shares not issued'}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
