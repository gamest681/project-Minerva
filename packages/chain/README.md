# Minerva chain nodes

Test network only. Test coins only. Not real money.

This package runs a Minerva node: blocks, mempool, proof of work, and peer sync. The coin name and symbol are read from `config/coin.json`. The placeholder there is name `Coin` and symbol `COIN`. Nothing in this package hardcodes a coin brand.

## Run

From the repo root:

```bash
npm install
npm test
docker compose up --build
```

`npm test` checks bad signatures, double spends, tampered blocks, the longest-chain rule, and three live nodes that mine, relay a transfer, and agree on one tip.

`docker compose up --build` starts node1, node2, node3, and the web app. RPC ports are 3001, 3002, and 3003. P2P ports are 4001, 4002, and 4003. The nodes follow the longest valid chain. Auto-mining is off so a person mines from the web app. Set `AUTO_MINE=true` on a service if you want that node to mine by itself.

```bash
curl -s http://127.0.0.1:3001/health
curl -s http://127.0.0.1:3002/health
curl -s http://127.0.0.1:3003/health
```

The first blocks are fast (genesis difficulty 2). Difficulty then moves toward a 10 second block. It is a count of leading hex zeros, clamped from 1 to 6. Health stays available while a node is mining.

Auto-mining is off in Compose. With `MINER_ADDRESS` unset and `AUTO_MINE=true`, rewards go to the published faucet address.

Reset stored chains:

```bash
docker compose down -v
```

### Without Docker

```bash
npm run build -w @minerva/chain
node packages/chain/dist/cli.js --print-faucet

RPC_PORT=3001 P2P_PORT=4001 PEERS=ws://127.0.0.1:4002,ws://127.0.0.1:4003 DATA_DIR=./data/node1 AUTO_MINE=true node packages/chain/dist/cli.js
RPC_PORT=3002 P2P_PORT=4002 PEERS=ws://127.0.0.1:4001,ws://127.0.0.1:4003 DATA_DIR=./data/node2 AUTO_MINE=true node packages/chain/dist/cli.js
RPC_PORT=3003 P2P_PORT=4003 PEERS=ws://127.0.0.1:4001,ws://127.0.0.1:4002 DATA_DIR=./data/node3 AUTO_MINE=true node packages/chain/dist/cli.js
```

`npm run dev -w @minerva/chain` runs one node from TypeScript on ports 3001 and 4001.

Environment: `RPC_PORT`, `P2P_PORT`, `PEERS` (comma-separated `ws://` URLs), `DATA_DIR`, `COIN_CONFIG`, `AUTO_MINE` (`true` or `1`), `MINER_ADDRESS`.

## HTTP

Balances and amounts are integer micros. One coin is `microsPerCoin` from config (1000000 in the placeholder file). Block reward and the faucet grant are coin counts in that file, stored and transferred as micros.

| Method | Path | Body |
| --- | --- | --- |
| GET | `/health` | |
| GET | `/chain` | |
| GET | `/blocks/:hash` | |
| GET | `/mempool` | |
| GET | `/peers` | |
| GET | `/balance/:address` | `{ "address", "balance" }` balance is micros |
| POST | `/tx` | a transfer, see below |
| POST | `/mine` | `{ "address" }` mines one block |
| POST | `/mine/auto` | `{ "address", "on": true }` or `false` |

`/health` includes the coin name and symbol, height, tip, peer count, and the faucet address. It does not include the faucet private key.

```bash
curl -s -X POST http://127.0.0.1:3001/mine \
  -H 'content-type: application/json' \
  -d '{"address":"liam1f212909096140ba6fa692bd8b2684b4192ed878b"}'
```

The faucet address for the published test key is `liam1f212909096140ba6fa692bd8b2684b4192ed878b`.

## Transfers

Address: `liam1` plus the first 20 bytes of sha256(compressed public key), lowercase hex.

A transfer's id is the hex sha256 of the canonical JSON of the unsigned fields. Canonical JSON sorts keys and has no whitespace. The signature is compact secp256k1 (`r||s`, 128 lowercase hex characters) over that raw 32-byte digest.

Signed fields:

- `amount` integer micros
- `from`
- `nonce` integer, must equal the sender's next nonce
- `publicKey` compressed secp256k1, lowercase hex
- `timestamp` integer milliseconds
- `to`

`signature` and `id` are not part of the hashed JSON. Do not add other fields. The sender needs a balance of at least `amount`. A second transfer that reuses a nonce, or spends coins already spent, is rejected as a double spend and dropped from the mempool.

Published test vector (test key only). Unsigned JSON:

```json
{"amount":1000000,"from":"liam1f212909096140ba6fa692bd8b2684b4192ed878b","nonce":0,"publicKey":"026a04ab98d9e4774ad806e302dddeb63bea16b5cb5f223ee77478e861bb583eb3","timestamp":0,"to":"liam14c98afd617dc61c12995e7cd96067f2c4c29fd97"}
```

- id: `4c3292e10f4189d4bc28f9dd466889cb8f8a368763de4b8ecc22248530135462`
- signature: `19336f757da530dc6842b277c360bef760caf55f64a5182b1698defc2f4afbd65649a624217504985ed9a51c408a15ef1a8d1993ffb15b8549dec34ac0b64872`

The faucet private key is `config/coin.json` `faucetPrivateKey` (`aa` repeated). The recipient key for this vector is `22` repeated 32 times. Both are published test keys.

## Consensus

A block is `{ index, timestamp, prevHash, difficulty, nonce, miner, reward, txs, hash }`. The hash is sha256 of the canonical JSON of the block without `hash`. Transactions inside that JSON omit the derived `id`. Proof of work: the hash starts with `difficulty` hex zeros.

Genesis is index 0, timestamp 0, previous hash of 64 zeros, difficulty 2, reward 0. The faucet grant (`faucetCoins` in config, 1000000 coins) is the starting balance of the faucet address. It is not a genesis block reward. Later blocks pay `blockRewardCoins` (50) as micros to `miner`.

Difficulty changes when the next index is 5, 10, 15, and so on. Compare the milliseconds from block `index - 5` to the tip with 50000 (5 times 10 seconds). The next difficulty is `round(old * 50000 / actual)`, clamped to 1..6. If the clock did not advance, difficulty becomes 6.

A node replaces its chain only when the offered chain is strictly longer and every block is valid. Same-length forks keep the chain the node already has. Invalid blocks are rejected: bad previous hash, bad proof of work, transaction id mismatch, bad signature, wrong reward, wrong difficulty, double spend.

Peers speak WebSocket. Messages are `hello`, `inv`, `getblocks`, `blocks`, and `tx`. Unknown parents get the full chain so a node can switch to a longer fork.

## Also on this node

The integrated app adds `GET /config`, `GET /txs`, `GET /tx/:id`, `GET /address/:address`, `POST /faucet`, and signed NFT, share, and shop routes. Those actions are transactions in the block, not a private database on one port. Share prices use the integer math in `packages/shares`.

- Wallet screens live in `web/`
- The mempool is memory-only and starts empty after a restart
- Same-length forks are not tie-broken; a node switches when a valid chain is longer
- A pair of nodes can show two sockets, one dialed and one accepted. Applying the same block or transfer twice is safe
- No authentication. The faucet private key is published for this test network. Do not use it outside the Minerva test network.
