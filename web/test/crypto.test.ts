import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canonicalJson,
  createWallet,
  signTransfer,
  verifyTransfer,
  walletFromPrivateKey,
} from '../shared/crypto.ts';

describe('crypto', () => {
  it('canonicalizes objects with sorted keys and no whitespace', () => {
    assert.equal(canonicalJson({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
  });

  it('derives a liam1 address and round-trips a signature', () => {
    const wallet = walletFromPrivateKey(
      'ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
    );
    assert.match(wallet.address, /^liam1[0-9a-f]{40}$/);
    assert.equal(wallet.publicKey.length, 66);
    const tx = signTransfer(
      {
        type: 'transfer',
        from: wallet.address,
        to: wallet.address,
        amount: 100,
        nonce: 0,
        timestamp: 1,
        publicKey: wallet.publicKey,
      },
      wallet.privateKey,
    );
    assert.equal(verifyTransfer(tx), true);
    assert.equal(verifyTransfer({ ...tx, amount: 101 }), false);
  });

  it('rejects a signature from a different key', () => {
    const alice = createWallet();
    const bob = createWallet();
    const tx = signTransfer(
      {
        type: 'transfer',
        from: alice.address,
        to: bob.address,
        amount: 5,
        nonce: 0,
        timestamp: 2,
        publicKey: alice.publicKey,
      },
      alice.privateKey,
    );
    const forged = signTransfer(
      {
        type: 'transfer',
        from: bob.address,
        to: alice.address,
        amount: 5,
        nonce: 0,
        timestamp: 2,
        publicKey: bob.publicKey,
      },
      bob.privateKey,
    );
    assert.equal(verifyTransfer({ ...tx, signature: forged.signature }), false);
  });
});
