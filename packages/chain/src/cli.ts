import { addressFromPrivate } from "./crypto.js";
import { loadCoinConfig } from "./config.js";
import { startNode } from "./node.js";

const config = loadCoinConfig();

if (process.argv.includes("--print-faucet")) {
  process.stdout.write(`${addressFromPrivate(config.faucetPrivateKey)}\n`);
  process.exit(0);
}

const rpcPort = Number(process.env.RPC_PORT ?? 3001);
const p2pPort = Number(process.env.P2P_PORT ?? 4001);
if (!Number.isInteger(rpcPort) || !Number.isInteger(p2pPort)) {
  console.error("RPC_PORT and P2P_PORT must be integers");
  process.exit(1);
}
const peers = (process.env.PEERS ?? "")
  .split(",")
  .map((item) => item.trim())
  .filter((item) => item.length > 0);
const dataDir = process.env.DATA_DIR ?? "./data";
const auto = process.env.AUTO_MINE === "true" || process.env.AUTO_MINE === "1";
const miner = (process.env.MINER_ADDRESS ?? addressFromPrivate(config.faucetPrivateKey)).toLowerCase();
const host = process.env.RPC_HOST?.trim() ? process.env.RPC_HOST.trim() : "0.0.0.0";

const node = await startNode({
  config,
  rpcPort,
  p2pPort,
  peers,
  dataDir,
  host,
  log: (message) => console.log(`[minerva :${rpcPort}] ${message}`),
});

console.log("Minerva test network demo. Test coins only. Not real money.");
console.log(config.note);

if (auto) {
  try {
    node.setAutoMine(miner, true);
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    await node.stop();
    process.exit(1);
  }
  console.log(`auto-mining test coins to ${miner}`);
}

const shutdown = () => {
  void node.stop().then(() => process.exit(0));
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
