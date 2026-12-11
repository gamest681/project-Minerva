import { apply, createState, defaultCoinConfig, spotPrice } from "./index.js";

const config = defaultCoinConfig();
let state = createState({
  config,
  coinBalances: { alice: 5_000_000_000n },
});

state = apply(state, {
  type: "mint_nft",
  creator: "alice",
  name: "Atlas",
  description: "Demo NFT",
  imageUrl: "https://example.test/atlas.png",
  id: "atlas",
});

state = apply(state, {
  type: "issue_shares",
  nftId: "atlas",
  creator: "alice",
  supply: 1_000_000n,
});

const opened = spotPrice(state, "atlas");
state = apply(state, {
  type: "buy",
  nftId: "atlas",
  address: "alice",
  coinMicros: 1_000_000_000n,
  timestamp: 1,
});
const afterBuy = spotPrice(state, "atlas");
const shares = state.shareBalances.alice?.atlas ?? 0n;
state = apply(state, {
  type: "sell",
  nftId: "atlas",
  address: "alice",
  shares,
  timestamp: 2,
});
const afterSell = spotPrice(state, "atlas");

console.log("Minerva test network. Test coins only.");
console.log(`Coin ${config.name} (${config.symbol}). ${config.microsPerCoin} micros = 1 coin.`);
console.log(`Issued spot ${opened} micros per share.`);
console.log(`After buy, spot ${afterBuy} micros per share, shares held ${shares}.`);
console.log(`After sell, spot ${afterSell} micros per share.`);
