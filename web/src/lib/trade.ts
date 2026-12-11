import { api, type Market } from '../api';

export function buyShares(port: number, nftId: string, privateKey: string, coinMicros: number) {
  return api<Market & { sharesOut: number }>(port, `/nfts/${nftId}/shares/buy`, {
    method: 'POST',
    body: JSON.stringify({ coinMicros, privateKey }),
  });
}

export function sellShares(port: number, nftId: string, privateKey: string, shares: number) {
  return api<Market & { coinsOut: number }>(port, `/nfts/${nftId}/shares/sell`, {
    method: 'POST',
    body: JSON.stringify({ shares, privateKey }),
  });
}

export function mintNft(port: number, privateKey: string, input: { name: string; description: string; imageUrl: string }) {
  return api<{ id: string; name: string }>(port, '/nft/mint', {
    method: 'POST',
    body: JSON.stringify({ ...input, privateKey }),
  });
}

export function issueShares(port: number, nftId: string, privateKey: string, supply: number) {
  return api<Market>(port, `/nfts/${nftId}/shares/issue`, {
    method: 'POST',
    body: JSON.stringify({ supply, privateKey }),
  });
}
