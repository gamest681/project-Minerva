import { useState } from 'react';
import { buyShares } from './trade';
import { useApp } from '../state';

export function useQuickBuy() {
  const { port, wallet, coin, quickBuy, pushToast, bump } = useApp();
  const [busy, setBusy] = useState('');

  async function buy(nftId: string, name: string) {
    if (!wallet || !coin || busy) return;
    const coinMicros = quickBuy * coin.microsPerCoin;
    if (!Number.isSafeInteger(coinMicros) || coinMicros <= 0) {
      pushToast('bad', 'Choose a buy size first');
      return;
    }
    setBusy(nftId);
    try {
      const result = await buyShares(port, nftId, wallet.privateKey, coinMicros);
      pushToast('ok', `Bought ${result.sharesOut.toLocaleString()} shares of ${name}.`);
      bump();
    } catch (error) {
      pushToast('bad', error instanceof Error ? error.message : 'Buy failed');
    } finally {
      setBusy('');
    }
  }

  return { buy, busy, preset: quickBuy, symbol: coin?.symbol ?? '' };
}
