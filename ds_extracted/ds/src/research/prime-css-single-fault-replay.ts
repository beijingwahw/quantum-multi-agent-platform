import { createHash } from 'node:crypto';
import {
  certifyPrimeCssTransversalFaultContainment,
  type PrimeCssTransversalFaultContainmentRequest,
} from './prime-css-transversal-fault-containment.js';
import { certifyPrimeCssLogicalBasis } from './prime-css-logical-certificate.js';
import { certifyPrimeCssSingleSiteLookup } from './prime-css-single-site-lookup.js';
import type { CenteredPrimeClifford } from './prime-css-transversal-clifford.js';
export interface PrimeCssSingleFaultReplayRequest extends PrimeCssTransversalFaultContainmentRequest {
  readonly maxFaults: number;
  readonly maxPropagationWork: number;
}
/** Exhaust every declared single gate-location Weyl fault, propagate its
 * actual centered Clifford coordinates to the endpoint, and independently
 * replay exact ideal CSS syndrome correction. */
export function replayPrimeCssSingleLocationFaults(input: PrimeCssSingleFaultReplayRequest) {
  const r = structuredClone(input),
    safe = (v: number, hi: number) => Number.isSafeInteger(v) && v >= 1 && v <= hi;
  if (!safe(r.maxFaults, 1000000) || !safe(r.maxPropagationWork, 10000000))
    throw new RangeError('Invalid bounded prime CSS fault replay');
  const structural = certifyPrimeCssTransversalFaultContainment(r);
  const scope =
    'exhaustive-declared-single-gate-location-centered-weyl-fault-replay-with-ideal-final-correction' as const;
  if (structural.certificate === null)
    return { status: 'structural-proof-withheld' as const, scope, certificate: null };
  const expected = BigInt(structural.certificate.classifiedSingleLocationWeylFaultChoices);
  if (expected > BigInt(r.maxFaults))
    return { status: 'fault-population-budget-exhausted' as const, scope, certificate: null };
  const blocks = new Map(
    r.program.blocks.map((b) => [
      b.id,
      {
        basis: certifyPrimeCssLogicalBasis(b.code),
        lookup: certifyPrimeCssSingleSiteLookup({
          code: b.code,
          maxErrors: r.maxLookupErrorsPerBlock,
        }),
      },
    ]),
  );
  const p = r.program.blocks[0]!.code.prime,
    mod = (a: number) => ((a % p) + p) % p;
  type Weyl = { x: number; z: number };
  const zero: Weyl = { x: 0, z: 0 };
  let work = 0,
    count = 0;
  const digest = createHash('sha256');
  class Exhausted extends Error {}
  const charge = () => {
    if (work === r.maxPropagationWork) throw new Exhausted();
    work++;
  };
  function local(v: Weyl, g: CenteredPrimeClifford): Weyl {
    charge();
    if (g === 'F') return { x: mod(-v.z), z: v.x };
    if (g === 'Finv') return { x: v.z, z: mod(-v.x) };
    if (g === 'P') return { x: v.x, z: mod(v.z + v.x) };
    if (g === 'Pinv') return { x: v.x, z: mod(v.z - v.x) };
    return v;
  }
  function replay(
    location: number,
    site: number,
    afterLocal: number | null,
    state: Map<string, Weyl>,
    faultLabel: readonly number[],
  ) {
    const op = r.program.operations[location]!;
    if (op.kind === 'local' && afterLocal !== null) {
      let v = state.get(op.blockId)!;
      for (const g of op.sitePrograms[site]!.slice(afterLocal + 1)) v = local(v, g);
      state.set(op.blockId, v);
    }
    for (const next of r.program.operations.slice(location + 1)) {
      charge();
      if (next.kind === 'local') {
        const v = state.get(next.blockId);
        if (v === undefined) continue;
        let updated = v;
        for (const g of next.sitePrograms[site] ?? []) updated = local(updated, g);
        state.set(next.blockId, updated);
      } else {
        const a = state.get(next.controlId) ?? zero,
          b = state.get(next.targetId) ?? zero;
        if (a.x === 0 && a.z === 0 && b.x === 0 && b.z === 0) continue;
        state.set(next.controlId, { x: a.x, z: mod(a.z - b.z) });
        state.set(next.targetId, { x: mod(a.x + b.x), z: b.z });
      }
    }
    const endpoints = [];
    for (const [id, w] of state) {
      charge();
      if (w.x === 0 && w.z === 0) continue;
      const block = blocks.get(id)!;
      if (site >= block.basis.physicalQudits || block.lookup.certificate === null)
        throw new Error('Single-fault site containment replay mismatch');
      const x = Array<number>(block.basis.physicalQudits).fill(0),
        z = [...x];
      x[site] = w.x;
      z[site] = w.z;
      const s = block.basis.classify(x, z),
        correction = block.lookup.certificate.lookup(s.xSyndrome, s.zSyndrome);
      if (correction === null) throw new Error('Single-fault endpoint lookup missing syndrome');
      const residual = block.basis.classify(
        x.map((v, i) => mod(v + correction.correctionX[i]!)),
        z.map((v, i) => mod(v + correction.correctionZ[i]!)),
      );
      if (
        [
          ...residual.xSyndrome,
          ...residual.zSyndrome,
          ...residual.logicalX,
          ...residual.logicalZ,
        ].some((v) => v !== 0)
      )
        throw new Error('Single-fault endpoint residual is nontrivial');
      endpoints.push([id, w.x, w.z]);
    }
    digest.update(JSON.stringify([op.id, site, afterLocal, faultLabel, endpoints]));
    digest.update('\n');
    count++;
  }
  try {
    for (const [i, op] of r.program.operations.entries()) {
      if (op.kind === 'local') {
        for (const [site, program] of op.sitePrograms.entries())
          for (const [gate, g] of program.entries()) {
            if (g === 'I') continue;
            for (let a = 1; a < p * p; a++) {
              charge();
              replay(i, site, gate, new Map([[op.blockId, { x: Math.floor(a / p), z: a % p }]]), [
                a,
              ]);
            }
          }
      } else {
        const n = blocks.get(op.controlId)!.basis.physicalQudits;
        for (let site = 0; site < n; site++)
          for (let a = 0; a < p * p; a++)
            for (let b = 0; b < p * p; b++) {
              if (a === 0 && b === 0) continue;
              charge();
              replay(
                i,
                site,
                null,
                new Map([
                  [op.controlId, { x: Math.floor(a / p), z: a % p }],
                  [op.targetId, { x: Math.floor(b / p), z: b % p }],
                ]),
                [a, b],
              );
            }
      }
    }
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'propagation-work-exhausted' as const, scope, certificate: null };
    throw e;
  }
  if (BigInt(count) !== expected)
    throw new Error('Full single-location fault replay population mismatch');
  return {
    status: 'certified-complete-replay' as const,
    scope,
    certificate: {
      programDigest: structural.certificate.programDigest,
      recordDigest: digest.digest('hex'),
      faultsReplayed: count,
      work,
      allResidualSyndromesAndLogicalLabelsZero: true as const,
      fullFaultToleranceClaimAllowed: false as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
