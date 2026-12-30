import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { constructPairedCapPunctures } from '../src/research/paired-cap-puncture.js';
const candidates = [];
for (let seed = 1; seed <= 32; seed++) {
  const r = constructPairedCapPunctures(47, 30_000_000, seed, 2, 1_100_000, 3);
  candidates.push({ seed, selectedY: r.selectedY });
}
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./paired-cap-directed-search.py', import.meta.url))],
  { input: JSON.stringify(candidates), encoding: 'utf8', timeout: 300000 },
);
if (p.status !== 0 || p.error)
  throw new Error('Independent directed selection failed: ' + (p.error?.message ?? p.stderr));
const result = JSON.parse(p.stdout) as {
  seed: number;
  step: number;
  score: number;
  selectedY: number[][];
};
const replay = constructPairedCapPunctures(
  47,
  20_000_000,
  undefined,
  2,
  1_100_000,
  3,
  result.selectedY,
);
if (result.score !== 0 || replay.heaviestLine !== 3 || replay.punctureRank !== 94)
  throw new Error('Directed selection did not reproduce a valid zero-triple candidate');
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/paired-cap-directed-seed6.json', import.meta.url), 'utf8'),
) as typeof result;
if (JSON.stringify(result) !== JSON.stringify(fixture))
  throw new Error('Directed search differs from frozen reproducible fixture');
console.log(JSON.stringify(result));
