import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";

export interface Wallet {
  privateKey: string;
  publicKey: string;
  address: string;
}

function normalizeHex(value: string): string {
  return value.trim().toLowerCase().replace(/^0x/, "");
}

export function addressFromPublicKey(publicKeyHex: string): string {
  const hex = normalizeHex(publicKeyHex);
  if (!/^[0-9a-f]{66}$/.test(hex)) {
    throw new Error("public key must be 33-byte compressed hex");
  }
  const bytes = hexToBytes(hex);
  secp256k1.ProjectivePoint.fromHex(bytes);
  const digest = sha256(bytes);
  return `liam1${bytesToHex(digest.slice(0, 20))}`;
}

export function isAddress(value: string): boolean {
  return /^liam1[0-9a-f]{40}$/.test(value);
}

export function importWallet(privateKeyHex: string): Wallet {
  const privateKey = normalizeHex(privateKeyHex);
  if (!/^[0-9a-f]{64}$/.test(privateKey)) {
    throw new Error("private key must be 32-byte hex");
  }
  const bytes = hexToBytes(privateKey);
  if (!secp256k1.utils.isValidPrivateKey(bytes)) {
    throw new Error("invalid private key");
  }
  const publicKey = bytesToHex(secp256k1.getPublicKey(bytes, true));
  return {
    privateKey,
    publicKey,
    address: addressFromPublicKey(publicKey),
  };
}

export function createWallet(): Wallet {
  return importWallet(bytesToHex(secp256k1.utils.randomPrivateKey()));
}
