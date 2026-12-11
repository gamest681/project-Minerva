import { secp256k1 } from "@noble/curves/secp256k1";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
import { ADDRESS_PREFIX } from "./constants.js";

export function sha256Hex(text: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(text)));
}

export function sha256Digest(text: string): Uint8Array {
  return sha256(new TextEncoder().encode(text));
}

export function normalizePrivKey(value: string): string {
  const hex = value.trim().toLowerCase().replace(/^0x/, "");
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error("bad private key");
  if (!secp256k1.utils.isValidPrivateKey(hexToBytes(hex))) throw new Error("bad private key");
  return hex;
}

export function publicKeyFromPrivate(privateKeyHex: string): string {
  const key = normalizePrivKey(privateKeyHex);
  return bytesToHex(secp256k1.getPublicKey(hexToBytes(key), true));
}

export function isCompressedPublicKey(value: string): boolean {
  if (!/^0[23][0-9a-f]{64}$/.test(value)) return false;
  try {
    secp256k1.ProjectivePoint.fromHex(value);
    return true;
  } catch {
    return false;
  }
}

export function addressFromPublicKey(publicKeyHex: string): string {
  const publicKey = publicKeyHex.toLowerCase();
  if (!isCompressedPublicKey(publicKey)) throw new Error("bad public key");
  const digest = sha256(hexToBytes(publicKey));
  return ADDRESS_PREFIX + bytesToHex(digest).slice(0, 40);
}

export function addressFromPrivate(privateKeyHex: string): string {
  return addressFromPublicKey(publicKeyFromPrivate(privateKeyHex));
}

export function isAddress(value: string): boolean {
  return /^liam1[0-9a-f]{40}$/.test(value);
}

/** Compact r||s signature over a 32-byte digest. */
export function signDigest(privateKeyHex: string, digest: Uint8Array): string {
  const key = normalizePrivKey(privateKeyHex);
  const signature = secp256k1.sign(digest, hexToBytes(key));
  return signature.toCompactHex();
}

export function verifyDigest(publicKeyHex: string, digest: Uint8Array, signatureHex: string): boolean {
  try {
    if (!isCompressedPublicKey(publicKeyHex)) return false;
    if (!/^[0-9a-f]{128}$/.test(signatureHex)) return false;
    return secp256k1.verify(signatureHex, digest, publicKeyHex);
  } catch {
    return false;
  }
}
