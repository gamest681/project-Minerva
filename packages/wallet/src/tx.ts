import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils";
import { canonicalJson } from "./canonical.js";
import { isSafeInteger } from "./format.js";
import { addressFromPublicKey, importWallet, isAddress } from "./wallet.js";

export interface UnsignedTransfer {
  from: string;
  to: string;
  amount: number;
  nonce: number;
  timestamp: number;
  publicKey: string;
}

export interface SignedTransfer extends UnsignedTransfer {
  signature: string;
}

export interface StoredTransfer extends SignedTransfer {
  id: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Fields covered by the tx id and the signature. `signature` is excluded. */
export function unsignedTransfer(tx: UnsignedTransfer): UnsignedTransfer {
  return {
    from: tx.from,
    to: tx.to,
    amount: tx.amount,
    nonce: tx.nonce,
    timestamp: tx.timestamp,
    publicKey: tx.publicKey,
  };
}

/** sha256(canonical JSON of the transfer without `signature`). */
export function txSigningHash(tx: UnsignedTransfer): Uint8Array {
  return sha256(utf8ToBytes(canonicalJson(unsignedTransfer(tx))));
}

export function txId(tx: UnsignedTransfer): string {
  return bytesToHex(txSigningHash(tx));
}

function lowerHex(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase().replace(/^0x/, "") : "";
}

export function parseUnsignedTransfer(value: unknown): UnsignedTransfer | undefined {
  if (!isRecord(value)) return undefined;
  const from = lowerHex(value.from);
  const to = lowerHex(value.to);
  const publicKey = lowerHex(value.publicKey);
  const { amount, nonce, timestamp } = value;
  if (!isAddress(from) || !isAddress(to)) return undefined;
  if (!isSafeInteger(amount) || amount <= 0) return undefined;
  if (!isSafeInteger(nonce) || nonce < 0) return undefined;
  if (!isSafeInteger(timestamp) || timestamp < 0) return undefined;
  if (!/^[0-9a-f]{66}$/.test(publicKey)) return undefined;
  return { from, to, amount, nonce, timestamp, publicKey };
}

export function parseSignedTransfer(value: unknown): SignedTransfer | undefined {
  if (!isRecord(value)) return undefined;
  const unsigned = parseUnsignedTransfer(value);
  const signature = lowerHex(value.signature);
  if (!unsigned) return undefined;
  if (!/^[0-9a-f]{128}$/.test(signature)) return undefined;
  return { ...unsigned, signature };
}

export function signTx(tx: UnsignedTransfer, privateKeyHex: string): SignedTransfer {
  const unsigned = parseUnsignedTransfer(tx);
  if (!unsigned) {
    throw new Error("invalid transfer");
  }
  const wallet = importWallet(privateKeyHex);
  if (wallet.address !== unsigned.from || wallet.publicKey !== unsigned.publicKey) {
    throw new Error("private key does not match from address");
  }
  const signature = secp256k1
    .sign(txSigningHash(unsigned), hexToBytes(wallet.privateKey))
    .toCompactHex()
    .toLowerCase();
  return { ...unsigned, signature };
}

export function verifyTx(tx: unknown): boolean {
  const signed = parseSignedTransfer(tx);
  if (!signed) return false;
  try {
    if (addressFromPublicKey(signed.publicKey) !== signed.from) return false;
    return secp256k1.verify(
      hexToBytes(signed.signature),
      txSigningHash(signed),
      hexToBytes(signed.publicKey),
    );
  } catch {
    return false;
  }
}
