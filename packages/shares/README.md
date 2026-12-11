# Minerva shares

Pure TypeScript state machine for NFT minting and share buy/sell on the Minerva test network. Test coins only. This package has no user interface and does not start a server.

The coin name and symbol come from `config/coin.json` at the repo root. Until that file exists, the placeholder is name `Coin` and symbol `COIN`. One coin is `1_000_000` micros. A new share market opens with a coin reserve of `1_000` coins in micros unless config sets `virtualReserveMicros` (or `virtualReserveCoins`).

## Run

From the repo root, after installing this package:

```bash
npm install --prefix packages/shares
npm test --prefix packages/shares
```

The test command is `npm test` in `packages/shares` (`npm test --prefix packages/shares` from the repo root).

A short script prints one mint, issue, buy, and sell:

```bash
npm run demo --prefix packages/shares
```

## API

`apply(state, action)` produces the next state. It does not mutate the state you pass in.

`spotPrice(coinReserve, shareReserve)` is coin micros per share, integer division. `spotPrice(state, nftId)` reads that market.

`createState({ config, coinBalances })` builds an empty book. Pass `config` to skip the coin file and use the placeholder plus your overrides. Call `createState()` with no config to read `config/coin.json` via `loadCoinConfig()`.

Amounts are `bigint`. There are no floating-point amounts.

### Actions

- `mint_nft` — `{ creator, name, description, imageUrl, id? }`. Anyone may mint. `shareSupply` starts at `0`.
- `issue_shares` — `{ nftId, creator, supply }`. Only the NFT creator can issue, and only once. `totalSupply` and `shareReserve` start at `supply`. `coinReserve` starts at the configured virtual amount. Those opening coins are the reserve, not a balance assigned to the creator. `k = coinReserve * shareReserve`.
- `buy` — `{ nftId, address, coinMicros, timestamp }`. Pays `coinMicros` into the reserve and takes shares out.
- `sell` — `{ nftId, address, shares, timestamp }`. Puts shares back into the reserve and takes coins out. The address must hold the shares.

Each trade is recorded as `{ nftId, side, address, coinMicros, shares, priceMicros, timestamp }`. `priceMicros` is the spot price after the trade. `side` is `buy` or `sell`.

## Integer constant product

Fee is `0`. Coin micros move one-for-one between the trader balance and the coin reserve.

Buy of `dC` micros:

- `newCoin = coinReserve + dC`
- `newShare = k / newCoin` (integer division)
- if `newCoin * newShare < k`, add one share back to the reserve
- `sharesOut = shareReserve - newShare`, which must be `> 0`

A buy whose integer division would take the entire share reserve fails.

Sell of `dS` shares:

- `newShare = shareReserve + dS`
- `newCoin = k / newShare` (integer division)
- if `newCoin * newShare < k`, add one micro back to the coin reserve
- `coinsOut = coinReserve - newCoin`, which must be `> 0`

That one-unit adjustment is what keeps `k` from decreasing. After every trade, `k = coinReserve * shareReserve`.

## Config

`loadCoinConfig()` reads `MINERVA_COIN_CONFIG`, then `config/coin.json` from the working directory or the repo root. Fields:

- `name`, `symbol` (also `coinName`, `coinSymbol`)
- `microsPerCoin`
- `virtualReserveMicros` (also `virtualLiquidityMicros`)
- `virtualReserveCoins` (also `virtualLiquidityCoins`), used only when a micros field is absent

Other keys in the file are ignored. A missing file uses the placeholder `Coin` / `COIN`.
