import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { shortId } from '@shared/format';
import { api, type Shop } from '../api';
import { Note } from '../components/Note';
import { useApp } from '../state';

export function ShopListPage() {
  const { port, wallet, refreshKey, bump } = useApp();
  const [shops, setShops] = useState<Shop[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [note, setNote] = useState('');
  const [bad, setBad] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancel = false;
    api<{ shops: Shop[] }>(port, '/shops')
      .then((body) => {
        if (!cancel) {
          setShops(body.shops);
          setError('');
        }
      })
      .catch((loadError: unknown) => {
        if (!cancel) setError(loadError instanceof Error ? loadError.message : 'Could not load shops');
      });
    return () => {
      cancel = true;
    };
  }, [port, refreshKey]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!wallet) {
      setBad(true);
      setNote('Create a test wallet before opening a shop.');
      return;
    }
    try {
      await api(port, '/shops', {
        method: 'POST',
        body: JSON.stringify({ name, description, privateKey: wallet.privateKey }),
      });
      setName('');
      setDescription('');
      setBad(false);
      setNote('Shop opened on the chain.');
      bump();
    } catch (createError) {
      setBad(true);
      setNote(createError instanceof Error ? createError.message : 'Could not open the shop');
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Shops</h1>
        <p>Open a shop from node {port} and list an NFT you hold. Buyers pay with test coins. The shop is a signed transaction on the chain.</p>
      </header>
      {error ? <Note kind="bad" text={error} /> : null}
      <section className="card">
        <h2>Open a shop</h2>
        <form onSubmit={(event) => void onCreate(event)} className="form-grid">
          <div>
            <label htmlFor="shop-name">Name</label>
            <input id="shop-name" data-testid="shop-name" value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div>
            <label htmlFor="shop-description">Description</label>
            <input
              id="shop-description"
              data-testid="shop-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>
          <button type="submit" className="primary" data-testid="shop-create">
            Create shop
          </button>
        </form>
        <Note kind={bad ? 'bad' : 'ok'} text={note} />
      </section>
      {shops.length === 0 ? <p className="muted">No shops on the chain yet.</p> : null}
      <div className="cards">
        {shops.map((shop) => (
          <Link key={shop.id} to={`/shops/${shop.id}`} className="nft-card" data-testid="shop-card">
            <h3>{shop.name}</h3>
            <p>{shop.description || 'No description'}</p>
            <span>
              {shop.listings.filter((listing) => listing.active).length} listed · {shortId(shop.owner, 10, 4)}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
