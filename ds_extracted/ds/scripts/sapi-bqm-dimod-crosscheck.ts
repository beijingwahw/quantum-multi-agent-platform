import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  serializeSapiSpinBqm,
  decodeSapiSpinBqmAnswer,
  type SapiBqmIsingModel,
} from '../src/core/qpu/sapi-bqm-codec.js';
let seed = 0x765ab;
const rand = (n: number) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return (seed >>> 7) % n;
};
const cases = Array.from({ length: 32 }, (_, id) => {
  const n = id === 30 ? 35 : id === 31 ? 65 : 1 + (id % 8);
  const model: SapiBqmIsingModel = {
    linear: Array.from({ length: n }, () => rand(17) / 4 - 2),
    offset: rand(13) / 4 - 1.5,
    quadratic: Array.from({ length: n }, (_, i) =>
      Array.from({ length: n - i - 1 }, (_, j) => ({
        left: i,
        right: j + i + 1,
        coefficient: rand(9) / 4 - 1,
      })),
    )
      .flat()
      .filter((e) => e.coefficient !== 0 && rand(3) === 0),
  };
  const spins = Array.from({ length: n <= 8 ? 2 ** n : 12 }, (_, m) =>
    Array.from({ length: n }, (_, i) => (n <= 8 ? ((m >> i) & 1) * 2 - 1 : rand(2) * 2 - 1)),
  );
  const encoded = serializeSapiSpinBqm(model);
  return { id, n, spins, model, bytes: encoded.bytes.toString('base64') };
});
const script = fileURLToPath(new URL('./sapi-bqm-dimod-crosscheck.py', import.meta.url));
const run = spawnSync(process.env.PYTHON ?? 'python', [script], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 60000,
  maxBuffer: 32 * 1024 * 1024,
});
if (run.error || run.status !== 0) throw new Error(run.error?.message ?? run.stderr);
const oracle = JSON.parse(run.stdout) as {
  dimodVersion: string;
  rows: Array<{
    id: number;
    offset: number;
    linear: number[];
    quadratic: SapiBqmIsingModel['quadratic'];
    packed: unknown;
    unpacked: unknown;
  }>;
};
assert.equal(oracle.rows.length, cases.length);
let samples = 0;
for (const [i, c] of cases.entries()) {
  const o = oracle.rows[i]!;
  assert.equal(o.id, c.id);
  assert.equal(o.offset, c.model.offset);
  assert.deepEqual(o.linear, c.model.linear);
  assert.deepEqual(o.quadratic, c.model.quadratic);
  const energy = (s: readonly number[]) =>
    c.model.offset! +
    c.model.linear.reduce((v, x, j) => v + x * s[j]!, 0) +
    c.model.quadratic.reduce((v, e) => v + e.coefficient * s[e.left]! * s[e.right]!, 0);
  const expected = {
    solutions: c.spins,
    energies: c.spins.map(energy),
    occurrences: c.spins.map((_, j) => j + 1),
  };
  assert.deepEqual(decodeSapiSpinBqmAnswer({ format: 'bq', data: o.packed }, c.n), expected);
  assert.deepEqual(decodeSapiSpinBqmAnswer({ format: 'bq', data: o.unpacked }, c.n), expected);
  samples += c.spins.length;
}
console.log(
  JSON.stringify({
    dimodVersion: oracle.dimodVersion,
    models: cases.length,
    spinRowsPerEncoding: samples,
    encodings: 2,
    scope: 'local actual Ocean dimod interoperability only; no SAPI requests',
  }),
);
