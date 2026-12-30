import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { constructPairedCapPunctures } from '../src/research/paired-cap-puncture.js';
const f = JSON.parse(
  readFileSync(new URL('./fixtures/paired-cap-directed-seed6.json', import.meta.url), 'utf8'),
) as { selectedY: number[][] };
const r = constructPairedCapPunctures(47, 20_000_000, undefined, 2, 1_100_000, 3, f.selectedY);
const p = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./paired-cap-directed-distance.py', import.meta.url))],
  { input: JSON.stringify(r), encoding: 'utf8', timeout: 1_200_000 },
);
if (p.status !== 0 || p.error)
  throw new Error(
    'Directed paired-cap independent oracle failed: ' + (p.error?.message ?? p.stderr),
  );
const x = JSON.parse(p.stdout) as {
  candidateDistance: { lower: number; upper: number };
  lineWitnessWeight: number;
  sublogarithmicOverheadCertified: boolean;
  results: Array<{
    degree: number;
    weight: number | string;
    status: string;
    entries?: number;
    compared?: number;
  }>;
};
if (
  x.lineWitnessWeight !== 8 ||
  x.candidateDistance.lower > x.candidateDistance.upper ||
  x.sublogarithmicOverheadCertified !== 592 < 94 * x.candidateDistance.lower
)
  throw new Error('Directed paired-cap proof inconsistency');
console.log(p.stdout.trim());

const six = x.results.find((r) => r.degree === 6 && r.weight === 6);
if (
  x.candidateDistance.lower !== 7 ||
  x.candidateDistance.upper !== 8 ||
  !x.sublogarithmicOverheadCertified ||
  six?.status !== 'excluded' ||
  six.entries !== 154032480 ||
  six.compared !== 1942062279
)
  throw new Error('Complete directed distance proof differs from frozen reference outcome');
