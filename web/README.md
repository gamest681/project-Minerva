# Minerva web

Minerva test network demo. Test coins only. Not real money.

The app brand is Minerva. The coin name and symbol come from coin config (`config/coin.json` at the repo root when that file exists, otherwise `web/config/coin.json`). The placeholder is name `Coin`, symbol `COIN`.

## Run with the real chain

From the repo root:

```bash
docker compose up --build
```

Open http://127.0.0.1:5173

That starts three peer nodes and this web app. A block mined on one node is copied by the others when it is the longest valid chain. NFT mint, share issue, buy, sell, and shop list or buy are signed transactions inside that chain.

`npm run dev` in this folder serves only the web app. It expects the chain nodes on ports 3001, 3002, and 3003.

## Package tests

```bash
npm test
```

`web/server` is the old single-process demo used by those tests. The screens you open talk to the chain nodes, not to that demo.

The faucet private key in coin config is a published test key. It controls test coins only.

1 coin = 1,000,000 micros, from `microsPerCoin` in config. Amounts stay integers.
