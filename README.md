# Minerva

Minerva test network demo. Test coins only. Not real money.

This is a small practice blockchain you can run on your computer. The coin name and symbol come from [`config/coin.json`](config/coin.json). Until a name is chosen, that file says **Coin** and **COIN**. The app is called Minerva. Nothing here is real money.

## What the words mean

A **block** is a page in a notebook that everyone shares. It lists some transactions and a puzzle answer that proves someone did the work to add the page. The pages are chained together. If two notebooks disagree, every node keeps the longer one that still follows the rules.

A **wallet** is a test key pair. The private key is a secret password that signs transactions. The address is the name other people send test coins to. It starts with `liam1`. The faucet key in the config file is published on purpose. It is only for this demo.

An **NFT** is a unique token you mint: a name, a short description, and an optional picture link. Minting does not need permission.

A **share** is a slice of that NFT. The creator can issue shares once. Buying spends test coins and takes shares out of a pool. Selling puts shares back and sends test coins out. The price is whole numbers only: coin reserve divided by share reserve. A buy makes the next share cost more. A sell makes it cost less.

## Start the test network

From this folder:

```bash
npm install
npm test
docker compose up --build
```

`npm test` checks the chain rules, signatures, double spends, and the share math.

`docker compose up --build` starts three nodes and the web app.

| What | Address |
| --- | --- |
| Web app | http://127.0.0.1:5173 |
| Node | http://127.0.0.1:3001 |
| Node | http://127.0.0.1:3002 |
| Node | http://127.0.0.1:3003 |

Open the web app. The home screen is **Trenches**: three lanes of NFT share markets (Fresh Drops, Final Stretch, and Graduated). Quick Buy spends test coins from the browser wallet. A footer on every page says this is a test network demo and the coins are test coins.

On Render, an empty chain is seeded at boot with sample NFTs and trades so those lanes are already populated. Seeding is skipped when the chain already has blocks.

The nodes do not mine until you click Mine, or until you mint, trade, or use a shop. Those actions sign a transaction and mine it into a block. The other nodes copy that block when it is the longest valid chain.

To wipe saved chains:

```bash
docker compose down -v
```

## Clicks to try

Use one browser window. You will make two wallets and keep both private keys, because the page holds one wallet at a time.

1. Open http://127.0.0.1:5173 . Click **Create wallet**. Copy the address and the test private key into a note. This is wallet A.
2. Click **New wallet**, then **Replace**. Copy wallet B's address and private key too.
3. Click **Request test coins** while wallet B is showing. The drip waits in the mempool.
4. Click **Forget**. The import box is on the page. Paste wallet A's private key and click **Import wallet**. Click **Request test coins** again.
5. Click **Mine one block**. That page confirms both drips. Both wallets now have test coins. Leave wallet A on screen.
6. In **Send**, paste wallet B's address, enter an amount such as `1`, and click **Send**.
7. Click **Mine one block** again so the send is in the chain.
8. Open **Explorer**. The three cards (3001, 3002, 3003) should show the same height. Click each one. The blocks match, because the nodes agreed on the longest valid chain.
9. Open **NFTs**. Enter a name, then click **Mint NFT**. The node mines your signed mint. Open the new NFT.
10. If you are the creator, enter a share supply such as `1000` and click **Issue shares**. The spot price appears.
11. Under **Buy**, enter `5` and click **Buy shares**. The spot price goes up. The chart and the trade table update.
12. Under **Sell**, enter the number of shares you hold (or `1`) and click **Sell shares**. The spot price goes down.
13. Open **Shops**. Enter a shop name and click **Create shop**. Open that shop.
14. Choose the NFT, enter a price such as `1`, and click **List NFT**.
15. Import wallet B. If B needs more test coins, request them and mine one block. Open the shop and click **Buy NFT**.
16. Go back to **Explorer** and click node 3002 and node 3003. The height matches node 3001, and the NFT, the trades, and the shop are on every node.

The faucet allows one drip per address every 60 seconds. One coin is 1,000,000 micros. The math uses integers only.

## Still for a later version

- No phone app, no accounts, and no password on the node. Anyone who can reach the ports can mine and can use the published faucet key.
- Shops sell the NFT itself. Share balances stay with the people who traded them.
- The pool's opening coins are virtual. They are not taken from a wallet.
- There is no fee. Same-length forks stay on the chain a node already has.
- Difficulty rises when blocks come in fast, so a later Mine click can take longer.
- Saved chains live in Docker volumes. The mempool is forgotten when a node restarts.
- This network is a demo. It is not a mainnet, and the coins are not money.
