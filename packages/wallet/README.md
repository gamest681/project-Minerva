# Minerva wallets

Minerva test network demo. Test coins only. Not real money.

This package creates wallets, signs transfers, drips test coins from a published faucet key, and serves explorer JSON. It runs on its own, without the chain package.

The coin **name** and **symbol** are read from `config/coin.json`. A repo-root `config/coin.json` wins when it exists. Otherwise this package uses `packages/wallet/config/coin.json` (placeholder name `Coin`, symbol `COIN`). Nothing in the page hardcodes that placeholder.

The faucet private key in that file is a **published test key**. It is not a secret and has no real value.

## Run

```bash
cd packages/wallet
npm install
npm test
npm run dev
```

`npm run dev` listens on `http://127.0.0.1:3010`.

Open that URL for the demo page, or use the CLI below. Set `MINERVA_NODE` if the CLI should talk to another URL.

## Create two wallets

```bash
npm run wallet -- create
npm run wallet -- create
```

Each command prints `address`, `publicKey`, and `privateKey`. Keep the two private keys somewhere in your terminal scrollback. They are test keys.

You can also `POST /wallets` on the node. The response includes the same test key.

## Faucet

```bash
npm run wallet -- faucet liam1...
```

Use wallet A's address. The drip size and cooldown come from `config/coin.json` (placeholder: 100 test coins, once per address every 60 seconds). With that placeholder file, the faucet address is `liam10f715baf5d4c2ed329785cef29e562f73488c8a2`. The dev server also prints it on startup. A second request for the same address inside that window returns `429` and `faucet cooldown`.

Check the balance:

```bash
npm run wallet -- balance liam1...
```

`balanceMicros` is the integer balance. `1` coin = `microsPerCoin` micros (placeholder `1000000`). There are no floats.

## Send

Whole coins, from wallet A to wallet B:

```bash
npm run wallet -- send <privateKeyA> <addressB> 1
```

The CLI reads A's nonce, signs a transfer locally, and `POST`s it to `/tx`. Spending the same coins twice, or replaying the same signed transfer, is rejected as a double spend. A bad signature is rejected.

`POST /transfer` is a localhost helper for the demo page. It accepts a test private key and a whole-coin amount, then signs on the node. Prefer `/tx` with a signature made by the wallet.

## HTTP

| Method | Path | Body |
| --- | --- | --- |
| `GET` | `/health` | |
| `GET` | `/` | demo page |
| `POST` | `/wallets` | |
| `POST` | `/wallets/import` | `{ "privateKey" }` |
| `POST` | `/faucet` | `{ "address" }` |
| `POST` | `/tx` | signed transfer |
| `POST` | `/transfer` | `{ "privateKey", "to", "amountCoins" }` |
| `GET` | `/txs` | recent transfers |
| `GET` | `/tx/:id` | one transfer |
| `GET` | `/address/:address` | balance, nonce, transfers |

A signed transfer is JSON with `from`, `to`, `amount` (micros), `nonce`, `timestamp`, `publicKey`, and `signature`. The tx id is hex sha256 of the canonical JSON of those fields except `signature`. Canonical JSON has sorted keys and no whitespace. The signature is a compact secp256k1 signature (64-byte hex, low-s) over that same sha256 digest. Addresses are `liam1` plus the first 20 bytes of sha256(compressed public key), hex.

## Library

```ts
import { createWallet, importWallet, signTx, verifyTx } from "@minerva/wallet";
```

Build declarations with `npm run build` before importing the compiled package.
