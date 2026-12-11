import fs from 'node:fs';
import path from 'node:path';
import { quoteBuy, quoteSell } from '../../packages/shares/dist/amm.js';
import { Chain, addressFromPrivate, loadCoinConfig } from '../../packages/chain/dist/index.js';
import { signAction, signTransfer } from '../../packages/chain/dist/tx.js';

const SUPPLY = 1_000_000n;
const MICROS = 1_000_000n;
const VIRTUAL = 1_000n * MICROS;
const GRADUATION = 400_000n;

const ITEMS = [
  { name: 'Neon Koi', ticker: 'KOI', style: 'wave', seed: 'koi', lane: 'fresh', progress: 12, ageMin: 0.2, blurb: 'A glowing koi circling a night pond.' },
  { name: 'Paper Tiger', ticker: 'TIGER', style: 'ember', seed: 'tiger', lane: 'fresh', progress: 18, ageMin: 0.05, blurb: 'Stripes of paper and heat.' },
  { name: 'Glass Saint', ticker: 'SAINT', style: 'prism', seed: 'saint', lane: 'fresh', progress: 24, ageMin: 3, blurb: 'Stained glass cut into a small saint.' },
  { name: 'Pixel Relic', ticker: 'RELIC', style: 'glyph', seed: 'relic', lane: 'fresh', progress: 8, ageMin: 1.2, blurb: 'An old pixel seal from a lost arcade.' },
  { name: 'Velvet Orbit', ticker: 'ORBIT', style: 'orbit', seed: 'orbit', lane: 'fresh', progress: 36, ageMin: 6, blurb: 'Rings of velvet light around a dark core.' },
  { name: 'Mint Ghost', ticker: 'GHOST', style: 'frost', seed: 'ghost', lane: 'fresh', progress: 48, ageMin: 11, blurb: 'A pale ghost pressed into ice.' },
  { name: 'Red Circuit', ticker: 'CIRC', style: 'pulse', seed: 'circuit', lane: 'stretch', progress: 64, ageMin: 28, blurb: 'A red board that hums when shares move.' },
  { name: 'Amber Vault', ticker: 'VAULT', style: 'ember', seed: 'vault', lane: 'stretch', progress: 74, ageMin: 46, blurb: 'Amber locked around a tiny vault door.' },
  { name: 'Night Market', ticker: 'NIGHT', style: 'nebula', seed: 'market', lane: 'stretch', progress: 81, ageMin: 70, blurb: 'Lanterns over a market that never closes.' },
  { name: 'Chrome Lily', ticker: 'LILY', style: 'bloom', seed: 'lily', lane: 'stretch', progress: 88, ageMin: 95, blurb: 'A chrome lily with a mirrored stem.' },
  { name: 'Static Idol', ticker: 'IDOL', style: 'signal', seed: 'idol', lane: 'stretch', progress: 94, ageMin: 130, blurb: 'An idol made of television static.' },
  { name: 'Golden Owl', ticker: 'OWL', style: 'relic', seed: 'owl', lane: 'grad', progress: 100, ageMin: 240, blurb: 'A gold owl watching the tape.' },
  { name: 'Blue Cathedral', ticker: 'CATH', style: 'prism', seed: 'cathedral', lane: 'grad', progress: 100, ageMin: 380, blurb: 'Blue glass stacked into a cathedral.' },
  { name: 'Iron Lotus', ticker: 'LOTUS', style: 'bloom', seed: 'lotus', lane: 'grad', progress: 100, ageMin: 520, blurb: 'Iron petals folded like a lotus.' },
  { name: 'Void Ticket', ticker: 'VOID', style: 'grid', seed: 'void', lane: 'grad', progress: 100, ageMin: 700, blurb: 'A ticket stub for a door that is not there.' },
];

const KEYS = ['11', '22', '33', '44', '55', '66', '77'].map((byte) => byte.repeat(32));

function chainLength(dir) {
  const file = path.join(dir, 'chain.json');
  if (!fs.existsSync(file)) return 0;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || !Array.isArray(parsed.blocks)) throw new Error('bad chain file');
    return parsed.blocks.length;
  } catch (error) {
    console.error(`[seed] ignoring unreadable chain at ${file}: ${error instanceof Error ? error.message : error}`);
    fs.rmSync(file, { force: true });
    return 0;
  }
}

function progressOf(shareReserve) {
  const sold = SUPPLY - shareReserve;
  return Math.min(100, Number((sold * 250n) / SUPPLY));
}

function inLane(lane, progress) {
  if (lane === 'fresh') return progress < 55;
  if (lane === 'stretch') return progress >= 55 && progress < 100;
  return progress >= 100;
}

function targetSold(item) {
  if (item.lane === 'grad') return 460_000n;
  return (GRADUATION * BigInt(item.progress)) / 100n;
}

function coinsForSold(target) {
  let lo = 1n;
  let hi = 80_000n * MICROS;
  let best = 0n;
  const pool = { coinReserve: VIRTUAL, shareReserve: SUPPLY, k: VIRTUAL * SUPPLY };
  while (lo <= hi) {
    const mid = (lo + hi) / 2n;
    try {
      const fill = quoteBuy(pool, mid);
      if (fill.sharesOut >= target) {
        best = mid;
        hi = mid - 1n;
      } else {
        lo = mid + 1n;
      }
    } catch {
      hi = mid - 1n;
    }
  }
  if (best <= 0n) throw new Error(`no buy reaches ${target} shares sold`);
  return best;
}

function splitCoins(total, weights) {
  const sum = weights.reduce((acc, weight) => acc + weight, 0n);
  const parts = weights.map((weight) => (total * weight) / sum);
  const drift = total - parts.reduce((acc, part) => acc + part, 0n);
  parts[parts.length - 1] += drift;
  return parts.filter((part) => part > 0n);
}

function applyBuy(pool, coins) {
  const fill = quoteBuy(pool, coins);
  return {
    pool: { coinReserve: fill.coinReserve, shareReserve: fill.shareReserve, k: fill.k },
    shares: fill.sharesOut,
  };
}

function planItem(item) {
  const weights = item.lane === 'fresh' ? [28n, 34n, 38n] : [10n, 12n, 14n, 16n, 18n, 15n, 15n];
  const parts = splitCoins(coinsForSold(targetSold(item)), weights);
  let pool = { coinReserve: VIRTUAL, shareReserve: SUPPLY, k: VIRTUAL * SUPPLY };
  const steps = [];
  const held = [0n, 0n, 0n, 0n];
  const sellAfter = Math.max(1, parts.length - 2);
  parts.forEach((coins, index) => {
    const bought = applyBuy(pool, coins);
    pool = bought.pool;
    const trader = index % 4;
    held[trader] += bought.shares;
    steps.push({ side: 'buy', trader, coinMicros: coins, shares: bought.shares });
    if (index + 1 === sellAfter) {
      let seller = 0;
      for (let i = 1; i < held.length; i += 1) if (held[i] > held[seller]) seller = i;
      const shares = held[seller] / 14n;
      if (shares > 0n) {
        try {
          const fill = quoteSell(pool, shares);
          pool = { coinReserve: fill.coinReserve, shareReserve: fill.shareReserve, k: fill.k };
          held[seller] -= shares;
          steps.push({ side: 'sell', trader: seller, coinMicros: fill.coinMicros, shares });
        } catch {
          // A tiny sell can fail the integer pool. The buys still stand.
        }
      }
    }
  });
  const progress = progressOf(pool.shareReserve);
  if (!inLane(item.lane, progress)) {
    throw new Error(`${item.ticker} landed at ${progress}% in ${item.lane}`);
  }
  return { ...item, steps, progress };
}

function pushTx(chain, nonces, tx) {
  const added = chain.addTx(tx);
  if (!added.ok) throw new Error(added.error);
  nonces.set(tx.from, (nonces.get(tx.from) ?? 0) + 1);
}

export async function seedTrenches({ dataRoot, coinConfig, rpcPorts }) {
  const dirs = rpcPorts.map((port) => path.join(dataRoot, `node${port}`));
  for (const dir of dirs) fs.mkdirSync(dir, { recursive: true });
  const lengths = dirs.map((dir) => chainLength(dir));
  const max = Math.max(...lengths);
  if (max >= 2) {
    const src = path.join(dirs[lengths.indexOf(max)], 'chain.json');
    for (let i = 0; i < dirs.length; i += 1) {
      if (lengths[i] <= 1) fs.copyFileSync(src, path.join(dirs[i], 'chain.json'));
    }
    console.log(`[seed] chain already has ${max - 1} blocks; left it in place`);
    return { seeded: false, height: max - 1 };
  }

  const started = Date.now();
  const config = loadCoinConfig(coinConfig);
  const plans = ITEMS.map((item) => planItem(item));
  const chain = Chain.open(config, dirs[0]);
  const faucet = addressFromPrivate(config.faucetPrivateKey);
  const creatorKey = KEYS[0];
  const creator = addressFromPrivate(creatorKey);
  const traderKeys = KEYS.slice(1, 5);
  const traders = traderKeys.map((key) => addressFromPrivate(key));
  const nonces = new Map();
  const need = [0n, 0n, 0n, 0n];
  for (const plan of plans) {
    for (const step of plan.steps) {
      if (step.side === 'buy') need[step.trader] += step.coinMicros;
    }
  }
  const now = Date.now();
  let faucetNonce = 0;
  const fund = (to, amount, timestamp) => {
    const tx = signTransfer(config.faucetPrivateKey, {
      to,
      amount: Number(amount),
      nonce: faucetNonce,
      timestamp,
    });
    faucetNonce += 1;
    pushTx(chain, nonces, tx);
  };
  fund(creator, 1_000n * MICROS, now - 8 * 60 * 60 * 1000);
  traders.forEach((address, index) => {
    const amount = need[index] + 20n * MICROS;
    if (amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('seed funding is too large');
    fund(address, amount, now - 8 * 60 * 60 * 1000 + index + 1);
  });

  for (const plan of plans) {
    const open = now - Math.round(plan.ageMin * 60_000);
    const mint = signAction(creatorKey, {
      type: 'mint_nft',
      name: plan.name,
      description: `$${plan.ticker} ${plan.blurb}`,
      imageUrl: `https://art.minerva.test/v1/${plan.style}/${plan.seed}`,
      nonce: nonces.get(creator) ?? 0,
      timestamp: Math.max(1, open - 1_000),
    });
    pushTx(chain, nonces, mint);
    const nftId = `nft-${mint.id.slice(0, 16)}`;
    const issue = signAction(creatorKey, {
      type: 'issue_shares',
      nftId,
      supply: Number(SUPPLY),
      nonce: nonces.get(creator) ?? 0,
      timestamp: Math.max(1, open),
    });
    pushTx(chain, nonces, issue);
    const span = Math.max(1_000, now - open);
    plan.steps.forEach((step, index) => {
      const timestamp = open + Math.floor(((index + 1) * span) / (plan.steps.length + 1));
      const key = traderKeys[step.trader];
      const from = traders[step.trader];
      const tx = signAction(key, step.side === 'buy'
        ? {
          type: 'buy_shares',
          nftId,
          coinMicros: Number(step.coinMicros),
          nonce: nonces.get(from) ?? 0,
          timestamp,
        }
        : {
          type: 'sell_shares',
          nftId,
          shares: Number(step.shares),
          nonce: nonces.get(from) ?? 0,
          timestamp,
        });
      pushTx(chain, nonces, tx);
    });
  }

  const realNow = Date.now;
  let clock = realNow() - 5 * 12_000;
  Date.now = () => clock;
  try {
    const miner = faucet;
    for (let i = 0; i < 6; i += 1) {
      await chain.mine(miner);
      clock += 12_000;
    }
  } finally {
    Date.now = realNow;
  }

  const file = path.join(dirs[0], 'chain.json');
  for (const dir of dirs.slice(1)) fs.copyFileSync(file, path.join(dir, 'chain.json'));
  const summary = plans.map((plan) => `${plan.ticker}:${plan.progress}`).join(' ');
  console.log(`[seed] posted ${plans.length} NFTs in ${Date.now() - started}ms (${summary})`);
  return { seeded: true, height: chain.height, count: plans.length };
}
