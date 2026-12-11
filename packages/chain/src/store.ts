import fs from "node:fs";
import path from "node:path";
import type { Block } from "./block.js";

export function loadBlocks(dataDir: string): Block[] | null {
  const file = path.join(dataDir, "chain.json");
  if (!fs.existsSync(file)) return null;
  const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { blocks?: unknown };
  if (!parsed || !Array.isArray(parsed.blocks)) throw new Error(`stored chain rejected: ${file}`);
  return parsed.blocks as Block[];
}

export function saveBlocks(dataDir: string, blocks: Block[]): void {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, "chain.json");
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ blocks }));
  fs.renameSync(tmp, file);
}
