import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  certifyWeightedRmSupport,
  type WeightedRmSupportRequest,
} from '../src/research/weighted-rm-support.js';
const pair: WeightedRmSupportRequest = {
  prime: 7,
  variables: 4,
  rmDegree: 6,
  weightTerms: [1, 2, 3, 4, 5].map((e, i) => ({
    powers: [e, 0, 0, 0],
    coefficient: [3, 6, 0, 4, 1][i]!,
  })),
  maxWork: 20_000_000,
};
const sphere: WeightedRmSupportRequest = {
  prime: 7,
  variables: 4,
  rmDegree: 7,
  weightTerms: Array.from({ length: 4 }, (_, i) => ({
    powers: Array.from({ length: 4 }, (_, j) => (i === j ? 2 : 0)),
    coefficient: 1,
  })),
  maxWork: 20_000_000,
};
const external = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./weighted-rm-rank-crosscheck.py', import.meta.url))],
  { encoding: 'utf8', timeout: 30000 },
);
if (external.status !== 0 || external.error)
  throw new Error(
    'Independent weighted RM rank oracle failed: ' + (external.error?.message ?? external.stderr),
  );
const out = JSON.parse(external.stdout) as {
  numpy: string;
  rows: Array<{ name: string; support: number; rank: number; output: number; output_rank: number }>;
};
if (out.rows.length !== 2) throw new Error('Missing rank cases');
for (const [i, input] of [pair, sphere].entries()) {
  const a = certifyWeightedRmSupport(input),
    b = out.rows[i]!;
  if (
    b.name !== ['paired-cap', 'sphere'][i] ||
    a.supportPoints !== b.support ||
    a.fullRank !== b.rank ||
    a.outputClassPoints !== b.output ||
    a.outputRank !== b.output_rank
  )
    throw new Error('Weighted RM rank mismatch');
}
console.log(JSON.stringify(out));
