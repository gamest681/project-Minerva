import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { shortId } from '@shared/format';
import { api, type Nft, type Shop } from '../api';
import { NftArt } from '../components/NftArt';
import { Note } from '../components/Note';
import { formatCoin, readCoinInput } from '../money';
import { useApp } from '../state';

export function ShopPage() {
  const { id = '' } = useParams();
  const { port, coin, wallet, refreshKey, bump } = useApp();
  const [shop, setShop] = useState<Shop | null>(null);
  const [nfts, setNfts] = useState<Nft[]>([]);
  const [nftId, setNftId] = useState('');
  const [price, setPrice] = useState('1');
  const [note, setNote] = useState('');
  const [bad, setBad] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancel = false;
    Promise.all([api<Shop>(port, `/shops/${id}`), api<{ nfts: Nft[] }>(port, '/nfts')])
      .then(([nextShop, body]) => {
        if (cancel) return;
        setShop(nextShop);
        setNfts(body.nfts);
        setError('');
      })
      .catch((loadError: unknown) => {
        if (!cancel) setError(loadError instanceof Error ? loadError.message : 'Could not load this shop');
      });
    return () => {
      cancel = true;
    };
  }, [port, id, refreshKey]);

  const mine = nfts.filter((nft) => wallet && nft.owner === wallet.address && !nft.listed);

  async function onList(event: FormEvent) {
    event.preventDefault();
    if (!wallet || !coin) return;
    setNote('');
    try {
      const priceMicros = readCoinInput(price, coin);
      const next = await api<Shop>(port, `/shops/${id}/listings`, {
        method: 'POST',
        body: JSON.stringify({ nftId, priceMicros, privateKey: wallet.privateKey }),
      });
      setShop(next);
      setBad(false);
      setNote('NFT listed.');
      bump();
    } catch (listError) {
      setBad(true);
      setNote(listError instanceof Error ? listError.message : 'Could not list that NFT');
    }
  }

  async function onBuy(listingId: string) {
    if (!wallet) return;
    setNote('');
    try {
      const result = await api<{ shop: Shop }>(port, `/listings/${listingId}/buy`, {
        method: 'POST',
        body: JSON.stringify({ privateKey: wallet.privateKey }),
      });
      setShop(result.shop);
      setBad(false);
      setNote('You bought this NFT. It is now in this wallet.');
      bump();
    } catch (buyError) {
      setBad(true);
      setNote(buyError instanceof Error ? buyError.message : 'Could not buy this listing');
    }
  }

  return (
    <div className="page">
      <p className="back">
        <Link to="/shops">All shops</Link>
      </p>
      {error ? <Note kind="bad" text={error} /> : null}
      {shop ? (
        <>
          <header className="page-head">
            <h1>{shop.name}</h1>
            <p>{shop.description || 'No description'}</p>
            <p className="caption mono">Owner {shortId(shop.owner, 12, 4)}</p>
          </header>
          <section className="card">
            <h2>Listings</h2>
            {shop.listings.length === 0 ? <p className="muted">Nothing listed yet.</p> : null}
            <ul className="listings">
              {shop.listings.map((listing) => (
                <li key={listing.id}>
                  <NftArt id={listing.nftId} name={listing.nft?.name ?? 'NFT'} imageUrl={listing.nft?.imageUrl} />
                  <div>
                    <strong>{listing.nft?.name ?? listing.nftId}</strong>
                    <span data-testid="listing-price">{coin ? formatCoin(listing.priceMicros, coin) : listing.priceMicros}</span>
                    <span className="caption">{listing.active ? 'Listed' : 'Sold'}</span>
                  </div>
                  {listing.active && wallet && wallet.address !== listing.seller ? (
                    <button type="button" className="primary" data-testid="listing-buy" onClick={() => void onBuy(listing.id)}>
                      Buy NFT
                    </button>
                  ) : null}
                  {listing.active && wallet && wallet.address === listing.seller ? <span className="caption">Your listing</span> : null}
                </li>
              ))}
            </ul>
          </section>
          <section className="card">
            <h2>List an NFT you hold</h2>
            <form onSubmit={(event) => void onList(event)} className="form-grid">
              <div>
                <label htmlFor="list-nft">NFT</label>
                <select id="list-nft" data-testid="list-nft" value={nftId} onChange={(event) => setNftId(event.target.value)}>
                  <option value="">Choose</option>
                  {mine.map((nft) => (
                    <option key={nft.id} value={nft.id}>
                      {nft.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="list-price">Price{coin ? ` (${coin.symbol})` : ''}</label>
                <input
                  id="list-price"
                  data-testid="list-price"
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                  inputMode="decimal"
                />
              </div>
              <button type="submit" className="primary" data-testid="list-submit" disabled={!wallet || !nftId}>
                List NFT
              </button>
            </form>
            <Note kind={bad ? 'bad' : 'ok'} text={note} />
          </section>
        </>
      ) : null}
    </div>
  );
}
