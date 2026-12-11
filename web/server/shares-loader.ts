import { spotPrice as localSpot } from './amm.ts';

type SpotFn = (market: { coinReserve: bigint; shareReserve: bigint }) => bigint;

/**
 * Prefer packages/shares spotPrice when that package is on disk and matches
 * integer coinReserve / shareReserve. Trade quotes stay in server/amm.ts,
 * which follows the protocol formula, because the package action schema is
 * owned by another branch and may be absent.
 */
export async function loadSpotPrice(): Promise<{ spotPrice: SpotFn; source: 'package' | 'demo' }> {
  const urls = [
    new URL('../../packages/shares/dist/index.js', import.meta.url),
    new URL('../../packages/shares/src/index.ts', import.meta.url),
  ];
  for (const url of urls) {
    try {
      const mod = (await import(url.href)) as { spotPrice?: SpotFn };
      if (typeof mod.spotPrice !== 'function') continue;
      const price = mod.spotPrice({ coinReserve: 1000n, shareReserve: 10n });
      if (price === 100n) return { spotPrice: mod.spotPrice, source: 'package' };
    } catch {
      // Package is not in this checkout, or its export shape does not match.
    }
  }
  return { spotPrice: localSpot, source: 'demo' };
}
