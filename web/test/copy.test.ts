import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function filesUnder(dir: string): string[] {
  const full = path.join(root, dir);
  const out: string[] = [];
  for (const entry of readdirSync(full)) {
    const child = path.join(full, entry);
    if (statSync(child).isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      out.push(...filesUnder(path.relative(root, child)));
    } else if (/\.(tsx?|css|html|md)$/.test(entry)) {
      out.push(child);
    }
  }
  return out;
}

const forbidden = /\b(profits?|invest(?:ment|ing)?|yields?|dividends?|earnings?|gains|APY|ROI|returns)\b/i;

describe('demo copy', () => {
  it('states that this is a Minerva test network demo with test coins', () => {
    const banner = readFileSync(path.join(root, 'shared/nodes.ts'), 'utf8');
    assert.match(banner, /Minerva test network demo\. Test coins only\. Not real money\./);
    const app = readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
    assert.match(app, /DEMO_BANNER/);
  });

  it('does not hardcode a coin brand or investment wording in the app', () => {
    const paths = ['src', 'server', 'shared', 'index.html', 'README.md'].flatMap((entry) => {
      const full = path.join(root, entry);
      return statSync(full).isDirectory() ? filesUnder(entry) : [full];
    });
    const problems: string[] = [];
    for (const file of paths) {
      const text = readFileSync(file, 'utf8');
      if (forbidden.test(text)) problems.push(`${path.relative(root, file)} matches forbidden wording`);
      if (file.includes(`${path.sep}src${path.sep}`) && /['"`]COIN['"`]/.test(text)) {
        problems.push(`${path.relative(root, file)} hardcodes a coin symbol`);
      }
    }
    assert.deepEqual(problems, []);
  });
});
