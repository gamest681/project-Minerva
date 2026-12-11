import { secp256k1 } from '@noble/curves/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';

export const ADDRESS_RE = /^liam1[0-9a-f]{40}$/;

export type TransferBody = {
  type: 'transfer';
  from: string;
  to: string;
  amount: number;
  nonce: number;
  timestamp: number;
  publicKey: string;
};

export type Transfer = TransferBody & {
  signature: string;
  id: string;
};

export type WalletAccount = {
  privateKey: string;
  publicKey: string;
  address: string;
};

export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
      throw new Error('Canonical JSON only accepts safe integers');
    }
    return String(value);
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'bigint') throw new Error('Canonical JSON does not accept bigint');
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
  }
  throw new Error('Unsupported JSON value');
}

export function sha256Hex(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

export function isAddress(value: string): boolean {
  return ADDRESS_RE.test(value);
}

export function addressFromPublicKey(publicKeyHex: string): string {
  const hash = sha256(hexToBytes(publicKeyHex));
  return `liam1${bytesToHex(hash.slice(0, 20))}`;
}

export function walletFromPrivateKey(privateKey: string): WalletAccount {
  const hex = privateKey.trim().toLowerCase().replace(/^0x/, '');
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    throw new Error('Private key must be 32-byte hex');
  }
  const bytes = hexToBytes(hex);
  if (!secp256k1.utils.isValidPrivateKey(bytes)) {
    throw new Error('Invalid private key');
  }
  const publicKey = bytesToHex(secp256k1.getPublicKey(bytes, true));
  return { privateKey: hex, publicKey, address: addressFromPublicKey(publicKey) };
}

export function createWallet(): WalletAccount {
  return walletFromPrivateKey(bytesToHex(secp256k1.utils.randomPrivateKey()));
}

export function transferPayload(tx: TransferBody): TransferBody {
  return {
    type: 'transfer',
    from: tx.from,
    to: tx.to,
    amount: tx.amount,
    nonce: tx.nonce,
    timestamp: tx.timestamp,
    publicKey: tx.publicKey,
  };
}

export function transferDigest(tx: TransferBody): Uint8Array {
  return sha256(utf8ToBytes(canonicalJson(transferPayload(tx))));
}

export function transferId(tx: TransferBody): string {
  return bytesToHex(transferDigest(tx));
}

function signDigest(digest: Uint8Array, privateKeyHex: string): string {
  const signature = secp256k1.sign(digest, hexToBytes(privateKeyHex));
  return typeof signature === 'string' ? signature : signature.toCompactHex();
}

/** Sign a transfer the chain node will accept. The signed JSON has no `type` field. */
export function signNodeTransfer(
  tx: { from: string; to: string; amount: number; nonce: number; timestamp: number; publicKey: string },
  privateKey: string,
): { from: string; to: string; amount: number; nonce: number; timestamp: number; publicKey: string; signature: string; id: string } {
  const account = walletFromPrivateKey(privateKey);
  const payload = {
    amount: tx.amount,
    from: tx.from.toLowerCase(),
    nonce: tx.nonce,
    publicKey: tx.publicKey.toLowerCase(),
    timestamp: tx.timestamp,
    to: tx.to.trim().toLowerCase(),
  };
  if (account.publicKey !== payload.publicKey || account.address !== payload.from) {
    throw new Error('Private key does not match the transfer');
  }
  const digest = sha256(utf8ToBytes(canonicalJson(payload)));
  const id = bytesToHex(digest);
  return { ...payload, id, signature: signDigest(digest, account.privateKey) };
}

export function signTransfer(tx: TransferBody, privateKey: string): Transfer {
  const account = walletFromPrivateKey(privateKey);
  if (account.publicKey !== tx.publicKey || account.address !== tx.from) {
    throw new Error('Private key does not match the transfer');
  }
  const digest = transferDigest(tx);
  return {
    ...transferPayload(tx),
    id: bytesToHex(digest),
    signature: signDigest(digest, account.privateKey),
  };
}

export function verifyTransfer(tx: Pick<Transfer, keyof Transfer>): boolean {
  try {
    if (!isAddress(tx.from) || !isAddress(tx.to)) return false;
    if (addressFromPublicKey(tx.publicKey) !== tx.from) return false;
    const digest = transferDigest(tx);
    if (tx.id !== bytesToHex(digest)) return false;
    return Boolean(secp256k1.verify(tx.signature, digest, hexToBytes(tx.publicKey)));
  } catch {
    return false;
  }
}
