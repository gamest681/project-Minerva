import assert from "node:assert/strict";
import test from "node:test";

import { apply, createState, defaultCoinConfig, spotPrice, SharesError } from "../src/index.js";
import type { BuyAction, MintNftAction, SellAction, SharesState } from "../src/index.js";

const NFT = "atlas";

function fresh(coinBalances: Record<string, bigint> = { alice: 5_000_000_000n }): SharesState {
  return createState({ config: defaultCoinConfig(), coinBalances });
}

function mint(creator: string, id: string, name = "Atlas"): MintNftAction {
  return {
    type: "mint_nft",
    creator,
    name,
    description: "A test NFT on the Minerva test network",
    imageUrl: "https://example.test/atlas.png",
    id,
  };
}

function issued(
  coinBalances?: Record<string, bigint>,
  supply = 1_000_000n,
): SharesState {
  let state = fresh(coinBalances);
  state = apply(state, mint("alice", NFT));
  state = apply(state, {
    type: "issue_shares",
    nftId: NFT,
    creator: "alice",
    supply,
  });
  return state;
}

function buy(coinMicros: bigint, timestamp: number, address = "alice"): BuyAction {
  return { type: "buy", nftId: NFT, address, coinMicros, timestamp };
}

function sell(shares: bigint, timestamp: number, address = "alice"): SellAction {
  return { type: "sell", nftId: NFT, address, shares, timestamp };
}

function snapshot(state: SharesState): string {
  return JSON.stringify(state, (_key, value: unknown) =>
    typeof value === "bigint" ? { $bigint: value.toString() } : value,
  );
}

function coinTotal(state: SharesState): bigint {
  let total = 0n;
  for (const amount of Object.values(state.coinBalances)) total += amount;
  for (const market of Object.values(state.markets)) total += market.coinReserve;
  return total;
}

function shareTotal(state: SharesState, nftId: string): bigint {
  const market = state.markets[nftId];
  let held = market?.shareReserve ?? 0n;
  for (const balances of Object.values(state.shareBalances)) {
    held += balances[nftId] ?? 0n;
  }
  return held;
}

function code(expected: string) {
  return (err: unknown): boolean => {
    assert.ok(err instanceof SharesError);
    assert.equal(err.code, expected);
    return true;
  };
}

test("buy raises the spot price", () => {
  const before = issued();
  const spotBefore = spotPrice(before, NFT);
  const after = apply(before, buy(1_000_000_000n, 1));
  const market = after.markets[NFT];
  assert.ok(market);
  const spotAfter = spotPrice(after, NFT);
  assert.equal(spotBefore, 1000n);
  assert.equal(spotAfter, 4000n);
  assert.ok(spotAfter > spotBefore);
  assert.equal(spotAfter, spotPrice(market.coinReserve, market.shareReserve));
  assert.equal(after.shareBalances.alice?.[NFT], 500_000n);
  assert.equal(after.coinBalances.alice, 4_000_000_000n);
  assert.equal(market.shareReserve, 500_000n);
  assert.equal(market.coinReserve, 2_000_000_000n);
  assert.equal(after.trades.length, 1);
  const trade = after.trades[0];
  assert.ok(trade);
  assert.equal(trade.side, "buy");
  assert.equal(trade.nftId, NFT);
  assert.equal(trade.address, "alice");
  assert.equal(trade.coinMicros, 1_000_000_000n);
  assert.equal(trade.shares, 500_000n);
  assert.equal(trade.priceMicros, spotAfter);
  assert.equal(trade.timestamp, 1);
  assert.equal(snapshot(before), snapshot(issued()));
});

test("sell lowers the spot price", () => {
  let state = issued();
  state = apply(state, buy(1_000_000_000n, 1));
  const spotBefore = spotPrice(state, NFT);
  const held = state.shareBalances.alice?.[NFT];
  assert.equal(held, 500_000n);
  assert.ok(held !== undefined);
  state = apply(state, sell(held, 2));
  const spotAfter = spotPrice(state, NFT);
  assert.equal(spotBefore, 4000n);
  assert.equal(spotAfter, 1000n);
  assert.ok(spotAfter < spotBefore);
  assert.equal(state.shareBalances.alice?.[NFT], undefined);
  assert.equal(state.coinBalances.alice, 5_000_000_000n);
  const trade = state.trades[1];
  assert.ok(trade);
  assert.equal(trade.side, "sell");
  assert.equal(trade.shares, 500_000n);
  assert.equal(trade.coinMicros, 1_000_000_000n);
  assert.equal(trade.priceMicros, spotAfter);
});

test("k does not decrease", () => {
  let state = issued();
  const k0 = state.markets[NFT]?.k;
  assert.equal(k0, 1_000_000_000_000_000n);
  state = apply(state, buy(123_456_789n, 1));
  const bought = state.markets[NFT];
  assert.ok(bought);
  assert.equal(bought.shareReserve, 890_110n);
  assert.equal(state.shareBalances.alice?.[NFT], 109_890n);
  assert.equal(bought.k, bought.coinReserve * bought.shareReserve);
  assert.ok(bought.k > k0);
  assert.equal(spotPrice(state, NFT), 1262n);
  const held = state.shareBalances.alice?.[NFT] ?? 0n;
  state = apply(state, sell(held / 2n, 2));
  const sold = state.markets[NFT];
  assert.ok(sold);
  assert.equal(sold.k, sold.coinReserve * sold.shareReserve);
  assert.ok(sold.k >= bought.k);
  state = apply(state, buy(1_000_000n, 3));
  const again = state.markets[NFT];
  assert.ok(again);
  assert.equal(again.k, again.coinReserve * again.shareReserve);
  assert.ok(again.k >= sold.k);
});

test("overbuy fails", () => {
  const state = issued({ alice: 2_000_000_000_000_000n });
  const market = state.markets[NFT];
  assert.ok(market);
  const before = snapshot(state);
  assert.throws(() => apply(state, buy(market.k, 1)), code("overbuy"));
  assert.equal(snapshot(state), before);
});

test("selling shares you do not hold fails", () => {
  const issuedState = issued({ alice: 5_000_000_000n, bob: 5_000_000_000n });
  const before = snapshot(issuedState);
  assert.throws(
    () =>
      apply(issuedState, {
        type: "sell",
        nftId: NFT,
        address: "bob",
        shares: 1n,
        timestamp: 1,
      }),
    code("insufficient_shares"),
  );
  assert.equal(snapshot(issuedState), before);

  const bought = apply(issuedState, buy(1_000_000_000n, 1));
  assert.equal(bought.shareBalances.alice?.[NFT], 500_000n);
  assert.throws(() => apply(bought, sell(500_001n, 2)), code("insufficient_shares"));
  assert.equal(snapshot(bought), snapshot(apply(issuedState, buy(1_000_000_000n, 1))));
});

test("only the creator can issue", () => {
  let state = fresh({ alice: 0n, bob: 0n });
  state = apply(state, mint("alice", NFT));
  state = apply(state, mint("bob", "other", "Other"));
  assert.equal(state.nfts.other?.creator, "bob");
  const before = snapshot(state);
  assert.throws(
    () =>
      apply(state, {
        type: "issue_shares",
        nftId: NFT,
        creator: "bob",
        supply: 1_000n,
      }),
    code("not_creator"),
  );
  assert.equal(snapshot(state), before);
  const next = apply(state, {
    type: "issue_shares",
    nftId: NFT,
    creator: "alice",
    supply: 1_000n,
  });
  assert.equal(next.markets[NFT]?.totalSupply, 1_000n);
  assert.equal(next.markets[NFT]?.shareReserve, 1_000n);
  assert.equal(next.nfts[NFT]?.shareSupply, 1_000n);
  assert.equal(next.shareBalances.alice?.[NFT], undefined);
});

test("a second issue fails", () => {
  const state = issued();
  const before = snapshot(state);
  assert.throws(
    () =>
      apply(state, {
        type: "issue_shares",
        nftId: NFT,
        creator: "alice",
        supply: 50n,
      }),
    code("already_issued"),
  );
  assert.equal(snapshot(state), before);
  assert.equal(state.markets[NFT]?.totalSupply, 1_000_000n);
  assert.equal(state.nfts[NFT]?.shareSupply, 1_000_000n);
});

test("integer conservation of coins", () => {
  let state = issued({ alice: 5_000_000_000n, bob: 5_000_000_000n });
  const start = coinTotal(state);
  assert.equal(shareTotal(state, NFT), 1_000_000n);

  const aliceBefore = state.coinBalances.alice ?? 0n;
  const reserveBefore = state.markets[NFT]?.coinReserve ?? 0n;
  state = apply(state, buy(123_456_789n, 1));
  assert.equal(state.coinBalances.alice, aliceBefore - 123_456_789n);
  assert.equal(state.markets[NFT]?.coinReserve, reserveBefore + 123_456_789n);
  assert.equal(coinTotal(state), start);
  assert.equal(shareTotal(state, NFT), 1_000_000n);

  const bobBefore = state.coinBalances.bob ?? 0n;
  const reserveMid = state.markets[NFT]?.coinReserve ?? 0n;
  state = apply(state, buy(1_000_000_000n, 2, "bob"));
  assert.equal(state.coinBalances.bob, bobBefore - 1_000_000_000n);
  assert.equal(state.markets[NFT]?.coinReserve, reserveMid + 1_000_000_000n);
  assert.equal(coinTotal(state), start);
  assert.equal(shareTotal(state, NFT), 1_000_000n);

  const bobShares = state.shareBalances.bob?.[NFT] ?? 0n;
  assert.ok(bobShares > 0n);
  const bobCoins = state.coinBalances.bob ?? 0n;
  const reserveHigh = state.markets[NFT]?.coinReserve ?? 0n;
  state = apply(state, sell(bobShares, 3, "bob"));
  const coinsOut = (state.coinBalances.bob ?? 0n) - bobCoins;
  assert.ok(coinsOut > 0n);
  assert.equal(reserveHigh - (state.markets[NFT]?.coinReserve ?? 0n), coinsOut);
  assert.equal(state.shareBalances.bob?.[NFT], undefined);
  assert.equal(coinTotal(state), start);
  assert.equal(shareTotal(state, NFT), state.markets[NFT]?.totalSupply);
});

test("anyone can mint an nft", () => {
  let state = createState({ config: defaultCoinConfig() });
  state = apply(state, {
    type: "mint_nft",
    creator: "alice",
    name: "A",
    description: "",
    imageUrl: "",
  });
  state = apply(state, {
    type: "mint_nft",
    creator: "bob",
    name: "B",
    description: "",
    imageUrl: "",
  });
  assert.equal(state.nfts["nft-1"]?.creator, "alice");
  assert.equal(state.nfts["nft-2"]?.creator, "bob");
  assert.equal(state.nfts["nft-1"]?.shareSupply, 0n);
  assert.equal(state.nfts["nft-2"]?.shareSupply, 0n);
});

test("a buy that cannot move a whole share fails", () => {
  const state = issued();
  const before = snapshot(state);
  assert.throws(() => apply(state, buy(1n, 1)), code("no_shares_out"));
  assert.equal(snapshot(state), before);
});

test("issue uses the virtual coin reserve from config", () => {
  let state = createState({
    config: {
      name: "Pebble",
      symbol: "PBL",
      virtualReserveMicros: 42_000_000n,
    },
    coinBalances: { alice: 0n },
  });
  assert.equal(state.config.name, "Pebble");
  assert.equal(state.config.symbol, "PBL");
  assert.equal(state.config.microsPerCoin, 1_000_000n);
  state = apply(state, mint("alice", NFT));
  state = apply(state, {
    type: "issue_shares",
    nftId: NFT,
    creator: "alice",
    supply: 10n,
  });
  const market = state.markets[NFT];
  assert.ok(market);
  assert.equal(market.coinReserve, 42_000_000n);
  assert.equal(market.shareReserve, 10n);
  assert.equal(market.k, 420_000_000n);
  assert.equal(spotPrice(state, NFT), 4_200_000n);
});
