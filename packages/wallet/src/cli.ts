import { DEMO_MESSAGE } from "./demo.js";
import { coinsToMicros } from "./format.js";
import { signTx } from "./tx.js";
import { createWallet, importWallet } from "./wallet.js";

const base = process.env.MINERVA_NODE ?? "http://127.0.0.1:3010";

function usage(): string {
  return [
    DEMO_MESSAGE,
    "",
    "Usage:",
    "  npm run wallet -- create",
    "  npm run wallet -- import <privateKey>",
    "  npm run wallet -- faucet <address>",
    "  npm run wallet -- send <privateKey> <toAddress> <wholeCoins>",
    "  npm run wallet -- balance <address>",
    "",
    `Node: ${base}`,
  ].join("\n");
}

async function api(pathname: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${base}${pathname}`, init);
  const body: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : `request failed (${response.status})`;
    throw new Error(message);
  }
  return body;
}

function printWallet(wallet: { address: string; publicKey: string; privateKey: string }): void {
  console.log(DEMO_MESSAGE);
  console.log(`address    ${wallet.address}`);
  console.log(`publicKey  ${wallet.publicKey}`);
  console.log(`privateKey ${wallet.privateKey}`);
  console.log("Test key. No real value.");
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "help" || command === "--help") {
    console.log(usage());
    return;
  }

  if (command === "create") {
    printWallet(createWallet());
    return;
  }

  if (command === "import") {
    const key = args[0];
    if (!key) throw new Error("private key is required");
    printWallet(importWallet(key));
    return;
  }

  if (command === "faucet") {
    const address = args[0];
    if (!address) throw new Error("address is required");
    const tx = await api("/faucet", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address }),
    });
    console.log(JSON.stringify(tx, null, 2));
    return;
  }

  if (command === "balance") {
    const address = args[0];
    if (!address) throw new Error("address is required");
    const account = await api(`/address/${address}`);
    console.log(JSON.stringify(account, null, 2));
    return;
  }

  if (command === "send") {
    const [privateKey, to, wholeCoinsText] = args;
    if (!privateKey || !to || !wholeCoinsText) {
      throw new Error("usage: send <privateKey> <toAddress> <wholeCoins>");
    }
    if (!/^[0-9]+$/.test(wholeCoinsText)) {
      throw new Error("wholeCoins must be a positive integer");
    }
    const wholeCoins = Number(wholeCoinsText);
    const wallet = importWallet(privateKey);
    const health = (await api("/health")) as {
      coin: { microsPerCoin: number; symbol: string };
    };
    const account = (await api(`/address/${wallet.address}`)) as { nonce: number };
    const signed = signTx(
      {
        from: wallet.address,
        to,
        amount: coinsToMicros(wholeCoins, health.coin.microsPerCoin),
        nonce: account.nonce,
        timestamp: Date.now(),
        publicKey: wallet.publicKey,
      },
      wallet.privateKey,
    );
    const tx = await api("/tx", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(signed),
    });
    console.log(JSON.stringify(tx, null, 2));
    return;
  }

  throw new Error(`unknown command: ${command}\n\n${usage()}`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "command failed";
  console.error(message);
  process.exit(1);
});
