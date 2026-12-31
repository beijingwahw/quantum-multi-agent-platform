import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { constructPairedCapPunctures } from '../src/research/paired-cap-puncture.js';
const r = constructPairedCapPunctures(47, 250_000_000, 1, 4, 1_100_000, 3);
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./paired-cap-half-distance.py', import.meta.url))],
  { input: JSON.stringify(r), encoding: 'utf8', timeout: 360000 },
);
if (p.status !== 0 || p.error)
  throw new Error(
    'Independent half-layer distance proof failed: ' + (p.error?.message ?? p.stderr),
  );
const result = JSON.parse(p.stdout) as {
  candidateZDistance: number;
  halfSearch: Array<{ degree: number; targetWeight: number; status: string; checked: number }>;
  weightSixWitness: { coordinates: number[][]; errors: number[] };
};
if (
  result.candidateZDistance !== 6 ||
  result.halfSearch.length !== 2 ||
  result.halfSearch[0]?.status !== 'witness' ||
  result.halfSearch[0].targetWeight !== 3 ||
  result.halfSearch[1]?.status !== 'excluded' ||
  result.halfSearch[1].checked !== 150920784 ||
  result.weightSixWitness.coordinates.length !== 6
)
  throw new Error('Independent half-layer exact distance disagreement');
console.log(JSON.stringify(result));
