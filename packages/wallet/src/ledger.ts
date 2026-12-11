import type { CoinConfig } from "./coinConfig.js";
import { bigintToJsonNumber } from "./format.js";
import {
  parseSignedTransfer,
  signTx,
  txId,
  verifyTx,
  type SignedTransfer,
  type StoredTransfer,
} from "./tx.js";
import { isAddress } from "./wallet.js";

export class LedgerError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, number | string>;

  constructor(
    code: string,
    message: string,
    status: number,
    details: Record<string, number | string> = {},
  ) {
    super(message);
    this.name = "LedgerError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

interface Account {
  balance: bigint;
  nonce: number;
}

export interface Ledger {
  config: CoinConfig;
  faucetAddress: string;
  apply(tx: unknown): StoredTransfer;
  faucet(address: string): StoredTransfer;
  getBalanceMicros(address: string): bigint;
  getNonce(address: string): number;
  getTx(id: string): StoredTransfer | undefined;
  listTxs(limit?: number): StoredTransfer[];
  txsForAddress(address: string, limit?: number): StoredTransfer[];
  totalSupplyMicros(): bigint;
  txCount(): number;
}

export function createLedger(options: { config: CoinConfig; now?: () => number }): Ledger {
  const { config } = options;
  const now = options.now ?? (() => Date.now());
  const accounts = new Map<string, Account>();
  const txs = new Map<string, StoredTransfer>();
  const order: string[] = [];
  const lastFaucetAt = new Map<string, number>();

  accounts.set(config.faucetAddress, {
    balance: BigInt(config.genesisFaucetMicros),
    nonce: 0,
  });

  function account(address: string): Account {
    let existing = accounts.get(address);
    if (!existing) {
      existing = { balance: 0n, nonce: 0 };
      accounts.set(address, existing);
    }
    return existing;
  }

  function apply(tx: unknown): StoredTransfer {
    const signed = parseSignedTransfer(tx);
    if (!signed) {
      throw new LedgerError("invalid_tx", "invalid transfer", 400);
    }
    if (!verifyTx(signed)) {
      throw new LedgerError("bad_signature", "bad signature", 400);
    }
    const id = txId(signed);
    if (txs.has(id)) {
      throw new LedgerError("double_spend", "double spend", 409);
    }
    const from = account(signed.from);
    if (signed.nonce < from.nonce) {
      throw new LedgerError("double_spend", "double spend", 409);
    }
    if (signed.nonce !== from.nonce) {
      throw new LedgerError("nonce_mismatch", "nonce mismatch", 400);
    }
    const amount = BigInt(signed.amount);
    if (from.balance < amount) {
      throw new LedgerError("insufficient_balance", "insufficient balance", 400);
    }
    const to = account(signed.to);
    from.balance -= amount;
    from.nonce += 1;
    to.balance += amount;
    const stored: StoredTransfer = { ...signed, id };
    txs.set(id, stored);
    order.push(id);
    return stored;
  }

  function faucet(address: string): StoredTransfer {
    if (!isAddress(address)) {
      throw new LedgerError("invalid_tx", "invalid address", 400);
    }
    if (address === config.faucetAddress) {
      throw new LedgerError("invalid_tx", "faucet address cannot request a drip", 400);
    }
    const timestamp = now();
    const last = lastFaucetAt.get(address);
    if (last !== undefined && timestamp - last < config.faucetCooldownMs) {
      const retryAfterMs = config.faucetCooldownMs - (timestamp - last);
      throw new LedgerError("faucet_cooldown", "faucet cooldown", 429, { retryAfterMs });
    }
    const faucetAccount = account(config.faucetAddress);
    const signed: SignedTransfer = signTx(
      {
        from: config.faucetAddress,
        to: address,
        amount: config.faucetDripMicros,
        nonce: faucetAccount.nonce,
        timestamp,
        publicKey: config.faucetPublicKey,
      },
      config.faucetPrivateKey,
    );
    const stored = apply(signed);
    lastFaucetAt.set(address, timestamp);
    return stored;
  }

  function listFrom(ids: string[], limit = 50): StoredTransfer[] {
    const size = Number.isSafeInteger(limit) ? Math.min(Math.max(limit, 1), 200) : 50;
    const selected: StoredTransfer[] = [];
    for (let index = ids.length - 1; index >= 0 && selected.length < size; index -= 1) {
      const tx = txs.get(ids[index]!);
      if (tx) selected.push(tx);
    }
    return selected;
  }

  return {
    config,
    faucetAddress: config.faucetAddress,
    apply,
    faucet,
    getBalanceMicros(address: string): bigint {
      if (!isAddress(address)) {
        throw new LedgerError("invalid_tx", "invalid address", 400);
      }
      return accounts.get(address)?.balance ?? 0n;
    },
    getNonce(address: string): number {
      if (!isAddress(address)) {
        throw new LedgerError("invalid_tx", "invalid address", 400);
      }
      return accounts.get(address)?.nonce ?? 0;
    },
    getTx(id: string): StoredTransfer | undefined {
      return txs.get(id);
    },
    listTxs(limit?: number): StoredTransfer[] {
      return listFrom(order, limit);
    },
    txsForAddress(address: string, limit?: number): StoredTransfer[] {
      if (!isAddress(address)) {
        throw new LedgerError("invalid_tx", "invalid address", 400);
      }
      const ids = order.filter((id) => {
        const tx = txs.get(id);
        return tx?.from === address || tx?.to === address;
      });
      return listFrom(ids, limit);
    },
    totalSupplyMicros(): bigint {
      let total = 0n;
      for (const entry of accounts.values()) total += entry.balance;
      return total;
    },
    txCount(): number {
      return order.length;
    },
  };
}

export function balanceJson(micros: bigint): number {
  return bigintToJsonNumber(micros);
}
