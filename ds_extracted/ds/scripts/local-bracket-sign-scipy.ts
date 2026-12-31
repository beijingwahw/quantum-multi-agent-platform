import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  certifyLocalBracketSigns,
  type LocalBracketSignRequest,
} from '../src/research/local-bracket-sign-certificate.js';
const run = spawnSync(
  process.env.PYTHON ?? 'python',
  [fileURLToPath(new URL('./local-bracket-sign-scipy.py', import.meta.url))],
  { encoding: 'utf8', timeout: 60000 },
);
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  scipyVersion: string;
  rows: Array<{
    request: LocalBracketSignRequest;
    cases: Array<{ negative: number; positive: number; zero: number; characteristicError: number }>;
  }>;
};
assert.equal(oracle.rows.length, 32);
let rejected = 0,
  maxCharacteristicError = 0;
for (const row of oracle.rows) {
  const cert = certifyLocalBracketSigns(row.request);
  for (const [i, c] of cert.cases.entries()) {
    const o = row.cases[i]!;
    assert.deepEqual(c.inertia, { negative: o.negative, positive: o.positive, zero: o.zero });
    if (!c.admissible) rejected++;
    assert.ok(o.characteristicError < 1e-12);
    maxCharacteristicError = Math.max(maxCharacteristicError, o.characteristicError);
  }
}
console.log(
  JSON.stringify(
    {
      scipyVersion: oracle.scipyVersion,
      states: oracle.rows.length,
      signCases: 4 * oracle.rows.length,
      rejected,
      maxCharacteristicError,
    },
    null,
    2,
  ),
);
