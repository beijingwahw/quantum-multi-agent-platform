import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { optimizeThreeQubitEcho } from '../src/research/three-qubit-echo.js';
let rng = 4271;
const draw = (n: number) => {
  rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
  return (rng >>> 16) % n;
};
const cases = [];
for (let trial = 0; trial < 48; trial++) {
  const denominator = 3 + draw(29),
    couplingSign = draw(2) ? 1 : -1;
  const angles = [draw(100) - 50, draw(100) - 50, draw(100) - 50] as const;
  for (const allowLocalCorrections of [false, true]) {
    const r = optimizeThreeQubitEcho({
      angleNumerators: angles,
      denominator,
      couplingSign,
      allowLocalCorrections,
    });
    cases.push({
      id: trial + ':' + String(allowLocalCorrections),
      signedAngles: r.shiftedAngleNumerators.map(
        (x) => (couplingSign * Number(x)) / Number(r.shiftedAngleDenominator),
      ),
      expected:
        Number(r.minimumScaledDuration.numerator) / Number(r.minimumScaledDuration.denominator),
    });
  }
}
const script = fileURLToPath(new URL('./three-qubit-echo-lp-crosscheck.py', import.meta.url));
const solver = spawnSync(process.env.PYTHON ?? 'python', [script], {
  input: JSON.stringify(cases),
  encoding: 'utf8',
  timeout: 30000,
});
if (solver.error || solver.status !== 0)
  throw new Error(
    'Optional actual HiGHS echo LP failed: ' + (solver.error?.message ?? solver.stderr),
  );
console.log(solver.stdout);
