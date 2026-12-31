import { createHash } from 'node:crypto';
import {
  certifyPrimeCssEncodedCliffordProgram,
  type PrimeCssEncodedCliffordProgramRequest,
} from './prime-css-encoded-clifford-program.js';
import type { CenteredPrimeClifford } from './prime-css-transversal-clifford.js';
export interface PrimeCssPhysicalGate {
  readonly sourceOperationId: string;
  readonly kind: Exclude<CenteredPrimeClifford, 'I'> | 'SUM';
  readonly operands: ReadonlyArray<{ readonly blockId: string; readonly site: number }>;
}
/** Expand the already verified encoded program into a complete actual
 * corresponding-site physical layer ledger; no invented target duration. */
export function compilePrimeCssPhysicalLayers(input: PrimeCssEncodedCliffordProgramRequest) {
  const r = structuredClone(input),
    verified = certifyPrimeCssEncodedCliffordProgram(r);
  const scope =
    'verified-prime-css-centered-gate-expansion-declared-physical-layers-not-device-timing' as const;
  if (verified.certificate === null)
    return { status: 'logical-program-proof-withheld' as const, scope, certificate: null };
  const blocks = new Map(r.blocks.map((b) => [b.id, b.code]));
  const cycles = new Map<number, PrimeCssPhysicalGate[][]>();
  for (const op of r.operations) {
    const layers = cycles.get(op.cycle) ?? [];
    const add = (layer: number, g: PrimeCssPhysicalGate) => {
      while (layers.length <= layer) layers.push([]);
      layers[layer]!.push(g);
    };
    if (op.kind === 'local') {
      for (const [site, program] of op.sitePrograms.entries())
        for (const [layer, kind] of program.entries()) {
          while (layers.length <= layer) layers.push([]);
          if (kind !== 'I')
            add(layer, {
              sourceOperationId: op.id,
              kind,
              operands: [{ blockId: op.blockId, site }],
            });
        }
    } else {
      const n = blocks.get(op.controlId)!.physicalQudits;
      for (let site = 0; site < n; site++)
        add(0, {
          sourceOperationId: op.id,
          kind: 'SUM',
          operands: [
            { blockId: op.controlId, site },
            { blockId: op.targetId, site },
          ],
        });
    }
    cycles.set(op.cycle, layers);
  }
  let gates = 0,
    activeQuditLayers = 0,
    peakActiveQudits = 0;
  const layers = [];
  for (const [cycle, rows] of cycles)
    for (const [layer, gatesInLayer] of rows.entries()) {
      const occupied = new Set<string>();
      for (const g of gatesInLayer)
        for (const q of g.operands) {
          const n = blocks.get(q.blockId)?.physicalQudits;
          if (n === undefined || q.site < 0 || q.site >= n)
            throw new Error('Invalid verified physical operand');
          const key = JSON.stringify([q.blockId, q.site]);
          if (occupied.has(key)) throw new Error('Verified physical layer double-books qudit');
          occupied.add(key);
        }
      gates += gatesInLayer.length;
      activeQuditLayers += occupied.size;
      peakActiveQudits = Math.max(peakActiveQudits, occupied.size);
      layers.push({ cycle, layer, gates: gatesInLayer, activeQudits: occupied.size });
    }
  if (
    gates !== verified.certificate.physicalGateCount ||
    layers.length !== verified.certificate.declaredOccupiedLayerDepth
  )
    throw new Error('Expanded physical layers disagree with verified program resource ledger');
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      programDigest: verified.certificate.programDigest,
      layerDigest: createHash('sha256')
        .update(JSON.stringify([verified.certificate.programDigest, layers]))
        .digest('hex'),
      physicalGateCount: gates,
      declaredResidentPhysicalQudits: verified.certificate.declaredResidentPhysicalQudits,
      declaredPhysicalLayers: layers.length,
      activeQuditLayers,
      peakActiveQudits,
      layers,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
