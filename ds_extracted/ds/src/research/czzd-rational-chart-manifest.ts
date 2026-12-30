import { createHash } from 'node:crypto';
import {
  encodeCzzdRationalSphereChart,
  decodeCzzdRationalSpherePoint,
  type CzzdRationalSphereChart,
} from './czzd-rational-sphere-codec.js';
import type {
  CzzdRationalTemplateRequest,
  CzzdRationalSpherePoint,
} from './czzd-rational-template.js';
export interface CzzdChartManifestRequest {
  readonly maxRationalBits: number;
  readonly factors: ReadonlyArray<{
    readonly id: string;
    readonly chart: Omit<CzzdRationalSphereChart, 'maxIntegerBits'>;
  }>;
}
function topology() {
  const out: Array<{ id: string; dimension: 1 | 2 | 3 }> = [
    { id: 'K0.q1', dimension: 3 },
    { id: 'K8.q1.Z', dimension: 1 },
    { id: 'K8.q1.Y', dimension: 1 },
  ];
  for (let k = 0; k < 8; k++) out.push({ id: `K${k}.q2`, dimension: 2 });
  out.push({ id: 'K8.q2', dimension: 3 });
  for (let k = 0; k < 5; k++) out.push({ id: `K${k}.q3`, dimension: 2 });
  out.push(
    { id: 'K5.q3', dimension: 3 },
    { id: 'K6.q3.Y', dimension: 1 },
    { id: 'K7.q3.Y', dimension: 1 },
    { id: 'K8.q3', dimension: 3 },
  );
  for (let k = 1; k <= 8; k++)
    for (const pair of ['12', '13', '23']) {
      if ((k === 3 && pair === '13') || (k === 6 && pair === '12') || (k === 7 && pair === '12'))
        continue;
      out.push({ id: `A${k}.${pair}`, dimension: 1 });
    }
  return out;
}
/** Fixed 42-factor chart manifest for the 63-dimensional CZZD Fig.1
 * template. The immutable gates cannot appear as variable parameters. */
export function compileCzzdRationalChartManifest(input: CzzdChartManifestRequest) {
  const r = structuredClone(input),
    spec = topology(),
    expected = new Map(spec.map((x) => [x.id, x.dimension])),
    points = new Map<string, CzzdRationalSpherePoint>();
  if (
    !Number.isSafeInteger(r.maxRationalBits) ||
    r.maxRationalBits < 1 ||
    r.maxRationalBits > 4096 ||
    r.factors.length !== spec.length
  )
    throw new RangeError('Invalid CZZD chart manifest count');
  for (const f of r.factors) {
    if (expected.get(f.id) !== f.chart.dimension || points.has(f.id))
      throw new RangeError('Unknown, fixed, duplicate or dimension-mismatched CZZD factor');
    points.set(
      f.id,
      encodeCzzdRationalSphereChart({ ...f.chart, maxIntegerBits: r.maxRationalBits }).point,
    );
  }
  const get = (id: string) => {
    const p = points.get(id);
    if (p === undefined) throw new RangeError('Missing CZZD chart factor');
    return p;
  };
  const template: CzzdRationalTemplateRequest = {
    q1Initial: get('K0.q1'),
    q1FinalZ: get('K8.q1.Z'),
    q1FinalY: get('K8.q1.Y'),
    q2XY: Array.from({ length: 8 }, (_, k) => get(`K${k}.q2`)),
    q2Final: get('K8.q2'),
    q3XY: Array.from({ length: 5 }, (_, k) => get(`K${k}.q3`)),
    q3K5: get('K5.q3'),
    q3Y: [get('K6.q3.Y'), get('K7.q3.Y')],
    q3Final: get('K8.q3'),
    couplings: Array.from({ length: 8 }, (_, k) =>
      ['12', '13', '23'].map((pair) =>
        expected.has(`A${k + 1}.${pair}`) ? get(`A${k + 1}.${pair}`) : null,
      ),
    ),
    maxRationalBits: r.maxRationalBits,
  };
  return {
    status: 'compiled-exact-CZZD-chart-manifest' as const,
    certificate: {
      template,
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r.maxRationalBits, spec.map((x) => [x.id, get(x.id)])]))
        .digest('hex'),
      factors: spec.length,
      realDimension: spec.reduce((z, x) => z + x.dimension, 0),
      universalParameterSynthesisEstablished: false as const,
    },
  };
}
/** Canonical inverse: fixed topology is reconstructed from a complete exact
 * rational template, preserving every adjustable parameter's identity. */
export function encodeCzzdRationalChartManifest(input: CzzdRationalTemplateRequest) {
  const r = structuredClone(input),
    pairs = ['12', '13', '23'],
    points = new Map<string, CzzdRationalSpherePoint>([
      ['K0.q1', r.q1Initial],
      ['K8.q1.Z', r.q1FinalZ],
      ['K8.q1.Y', r.q1FinalY],
      ['K8.q2', r.q2Final],
      ['K5.q3', r.q3K5],
      ['K8.q3', r.q3Final],
    ]),
    spec = topology();
  if (
    r.q2XY.length !== 8 ||
    r.q3XY.length !== 5 ||
    r.q3Y.length !== 2 ||
    r.couplings.length !== 8 ||
    r.couplings.some((x) => x.length !== 3)
  )
    throw new RangeError('Invalid template shape');
  r.q2XY.forEach((x, k) => points.set(`K${k}.q2`, x));
  r.q3XY.forEach((x, k) => points.set(`K${k}.q3`, x));
  r.q3Y.forEach((x, k) => points.set(`K${k + 6}.q3.Y`, x));
  for (const [k, row] of r.couplings.entries())
    for (const [i, x] of row.entries()) {
      const id = `A${k + 1}.${pairs[i]!}`,
        variable = spec.some((f) => f.id === id);
      if ((variable && x === null) || (!variable && x !== null))
        throw new RangeError('Fixed coupling shape mismatch');
      if (x !== null) points.set(id, x);
    }
  const factors = spec.map((f) => {
    const p = points.get(f.id);
    if (p === undefined) throw new RangeError('Missing variable factor');
    const d = decodeCzzdRationalSpherePoint(p, r.maxRationalBits).chart;
    if (d.dimension !== f.dimension) throw new RangeError('Factor sphere dimension mismatch');
    const { maxIntegerBits: _, ...chart } = d;
    return { id: f.id, chart };
  });
  const manifest = { maxRationalBits: r.maxRationalBits, factors };
  return {
    status: 'encoded-canonical-CZZD-chart-manifest' as const,
    manifest,
    certificate: compileCzzdRationalChartManifest(manifest).certificate,
  };
}
