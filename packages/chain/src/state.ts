import { faucetGrantMicros, type CoinConfig } from "./config.js";
import { addressFromPrivate } from "./crypto.js";

type TransferLike = { from: string; to: string; amount: number; nonce: number };

export type Account = { balance: number; nonce: number };
export type Ledger = Map<string, Account>;

export type ApplyResult = { ok: true; ledger: Ledger } | { ok: false; error: string };

export function cloneLedger(ledger: Ledger): Ledger {
  const copy: Ledger = new Map();
  for (const [address, account] of ledger) {
    copy.set(address, { balance: account.balance, nonce: account.nonce });
  }
  return copy;
}

export function initialLedger(config: CoinConfig): Ledger {
  const ledger: Ledger = new Map();
  ledger.set(addressFromPrivate(config.faucetPrivateKey), {
    balance: faucetGrantMicros(config),
    nonce: 0,
  });
  return ledger;
}

export function balanceOf(ledger: Ledger, address: string): number {
  return ledger.get(address)?.balance ?? 0;
}

export function nonceOf(ledger: Ledger, address: string): number {
  return ledger.get(address)?.nonce ?? 0;
}

export function applyReward(ledger: Ledger, miner: string, reward: number): ApplyResult {
  if (!Number.isSafeInteger(reward) || reward < 0) return { ok: false, error: "bad reward" };
  if (reward === 0) return { ok: true, ledger };
  const next = cloneLedger(ledger);
  const account = next.get(miner) ?? { balance: 0, nonce: 0 };
  const balance = account.balance + reward;
  if (!Number.isSafeInteger(balance)) return { ok: false, error: "balance overflow" };
  next.set(miner, { balance, nonce: account.nonce });
  return { ok: true, ledger: next };
}

export function applyTransfer(ledger: Ledger, tx: TransferLike): ApplyResult {
  if (!Number.isSafeInteger(tx.amount) || tx.amount <= 0) return { ok: false, error: "bad amount" };
  const next = cloneLedger(ledger);
  const from = next.get(tx.from) ?? { balance: 0, nonce: 0 };
  if (tx.nonce !== from.nonce) {
    return { ok: false, error: tx.nonce < from.nonce ? "double spend" : "bad nonce" };
  }
  if (tx.amount > from.balance) return { ok: false, error: "double spend" };
  if (tx.to === tx.from) {
    next.set(tx.from, { balance: from.balance, nonce: from.nonce + 1 });
    return { ok: true, ledger: next };
  }
  const to = next.get(tx.to) ?? { balance: 0, nonce: 0 };
  const credit = to.balance + tx.amount;
  if (!Number.isSafeInteger(credit)) return { ok: false, error: "balance overflow" };
  next.set(tx.from, { balance: from.balance - tx.amount, nonce: from.nonce + 1 });
  next.set(tx.to, { balance: credit, nonce: to.nonce });
  return { ok: true, ledger: next };
}
