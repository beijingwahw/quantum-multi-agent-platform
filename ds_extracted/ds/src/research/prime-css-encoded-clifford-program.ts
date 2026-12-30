import { createHash } from 'node:crypto';
import {
  certifyPrimeCssLogicalBasis,
  type PrimeCssLogicalCode,
} from './prime-css-logical-certificate.js';
import {
  certifyPrimeCssTransversalClifford,
  type CenteredPrimeClifford,
} from './prime-css-transversal-clifford.js';
import { certifyPrimeCssTransversalSum } from './prime-css-transversal-sum.js';
export type PrimeCssEncodedCliffordOperation = { readonly id: string; readonly cycle: number } & (
  | {
      readonly kind: 'local';
      readonly blockId: string;
      readonly sitePrograms: ReadonlyArray<readonly CenteredPrimeClifford[]>;
    }
  | { readonly kind: 'sum'; readonly controlId: string; readonly targetId: string }
);
export interface PrimeCssEncodedCliffordProgramRequest {
  readonly blocks: ReadonlyArray<{ readonly id: string; readonly code: PrimeCssLogicalCode }>;
  readonly operations: readonly PrimeCssEncodedCliffordOperation[];
  readonly expectedLogicalImages?: ReadonlyArray<readonly number[]>;
}
/** Compose independently verified actual centered transversal Clifford gate
 * witnesses into an exact logical Weyl program and declared layer resource
 * ledger. This is a restricted code-space compiler, not device execution. */
export function certifyPrimeCssEncodedCliffordProgram(
  input: PrimeCssEncodedCliffordProgramRequest,
) {
  const r = structuredClone(input),
    label = (v: unknown): v is string =>
      typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
  if (r.blocks.length < 1 || r.blocks.length > 32 || r.operations.length > 256)
    throw new RangeError('Invalid bounded encoded CSS Clifford program');
  const blocks = new Map<
    string,
    {
      code: PrimeCssLogicalCode;
      basis: ReturnType<typeof certifyPrimeCssLogicalBasis>;
      offset: number;
    }
  >();
  let k = 0,
    resident = 0,
    p = 0;
  for (const block of r.blocks) {
    if (!label(block.id) || blocks.has(block.id))
      throw new RangeError('Invalid or duplicate encoded CSS block');
    const basis = certifyPrimeCssLogicalBasis(block.code);
    if (basis.prime === 2 || (p !== 0 && p !== basis.prime))
      throw new RangeError('Incompatible odd-prime Clifford program blocks');
    p = basis.prime;
    blocks.set(block.id, { code: block.code, basis, offset: k });
    k += basis.logicalQudits;
    resident += basis.physicalQudits;
  }
  if (k > 32) throw new RangeError('Encoded CSS logical population exceeds bounded program');
  if (
    r.expectedLogicalImages !== undefined &&
    (r.expectedLogicalImages.length !== 2 * k ||
      r.expectedLogicalImages.some(
        (row) => row.length !== 2 * k || row.some((a) => !Number.isInteger(a) || a < 0 || a >= p),
      ))
  )
    throw new RangeError('Invalid expected encoded Clifford program images');
  let images = Array.from({ length: 2 * k }, (_, i) =>
    Array.from({ length: 2 * k }, (_, j) => Number(i === j)),
  );
  const scope =
    'verified-restricted-centered-prime-css-encoded-clifford-program-not-noisy-circuit' as const;
  let previousCycle = -1,
    gateCount = 0;
  const operationIds = new Set<string>(),
    used = new Set<string>(),
    cycleLayers = new Map<number, number>(),
    ledger = [];
  const mod = (v: number) => ((v % p) + p) % p;
  for (const op of r.operations) {
    if (
      !label(op.id) ||
      operationIds.has(op.id) ||
      !Number.isSafeInteger(op.cycle) ||
      op.cycle < 0 ||
      op.cycle < previousCycle
    )
      throw new RangeError('Invalid encoded Clifford operation order or identity');
    operationIds.add(op.id);
    if (op.cycle !== previousCycle) {
      used.clear();
      previousCycle = op.cycle;
    }
    const kind: unknown = op.kind;
    if (kind !== 'local' && kind !== 'sum')
      throw new RangeError('Invalid encoded Clifford operation kind');
    const ids = op.kind === 'local' ? [op.blockId] : [op.controlId, op.targetId];
    if (new Set(ids).size !== ids.length || ids.some((id) => used.has(id) || !blocks.has(id)))
      throw new RangeError('Encoded Clifford simultaneous block conflict');
    for (const id of ids) used.add(id);
    const selected = ids.map((id) => blocks.get(id)!);
    const offsets = selected.flatMap((b) =>
      Array.from({ length: b.basis.logicalQudits }, (_, i) => b.offset + i),
    );
    const coordinates = [...offsets, ...offsets.map((i) => k + i)];
    let local: ReadonlyArray<readonly number[]>, digest: string, gates: number, layers: number;
    if (op.kind === 'local') {
      const e = certifyPrimeCssTransversalClifford({
        code: selected[0]!.code,
        sitePrograms: op.sitePrograms,
      });
      if (e.certificate === null)
        return {
          status: 'operation-proof-withheld' as const,
          scope,
          certificate: null,
          failedOperation: op.id,
        };
      local = e.certificate.logicalImages;
      digest = e.certificate.programDigest;
      gates = op.sitePrograms.reduce(
        (s, program) => s + program.filter((g) => g !== 'I').length,
        0,
      );
      layers = Math.max(0, ...op.sitePrograms.map((program) => program.length));
    } else {
      const e = certifyPrimeCssTransversalSum({
        control: selected[0]!.code,
        target: selected[1]!.code,
      });
      if (e.certificate === null)
        return {
          status: 'operation-proof-withheld' as const,
          scope,
          certificate: null,
          failedOperation: op.id,
        };
      local = e.certificate.logicalImages;
      digest = e.certificate.transportDigest;
      gates = e.certificate.physicalPairs;
      layers = 1;
    }
    images = images.map((row) => {
      const next = [...row];
      for (const [j, global] of coordinates.entries())
        next[global] = coordinates.reduce((sum, i, a) => mod(sum + row[i]! * local[a]![j]!), 0);
      return next;
    });
    gateCount += gates;
    cycleLayers.set(op.cycle, Math.max(cycleLayers.get(op.cycle) ?? 0, layers));
    ledger.push({
      id: op.id,
      cycle: op.cycle,
      blockIds: ids,
      witnessDigest: digest,
      physicalGateCount: gates,
      declaredLayerDepth: layers,
    });
  }
  const symplectic = (a: readonly number[], b: readonly number[]) =>
    a.slice(0, k).reduce((s, x, i) => mod(s + x * b[k + i]! - a[k + i]! * b[i]!), 0);
  for (const [i, a] of images.entries())
    for (const [j, b] of images.entries())
      if (symplectic(a, b) !== (i < k && j === i + k ? 1 : i >= k && j === i - k ? p - 1 : 0))
        throw new Error('Encoded program logical symplectic invariant');
  if (
    r.expectedLogicalImages !== undefined &&
    images.some((row, i) => row.some((v, j) => v !== r.expectedLogicalImages![i]![j]))
  )
    return { status: 'logical-program-mismatch' as const, scope, certificate: null };
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      programDigest: createHash('sha256')
        .update(JSON.stringify([r, ledger]))
        .digest('hex'),
      prime: p,
      logicalQudits: k,
      declaredResidentPhysicalQudits: resident,
      logicalImages: images,
      physicalGateCount: gateCount,
      declaredOccupiedLayerDepth: [...cycleLayers.values()].reduce((a, b) => a + b, 0),
      ledger,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
