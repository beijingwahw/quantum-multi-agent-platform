import {
  decodeCssFiniteShadow,
  type CssFiniteShadowDecoderRequest,
} from './css-finite-shadow-decoder.js';
import { verifyCssFiniteShadowDecoder } from './css-finite-shadow-decoder-replay.js';
import {
  certifyCssFiniteDecoderContraction,
  type CssFiniteDecoderContractionRequest,
} from './css-finite-decoder-contraction.js';
import { verifyCssFiniteDecoderContraction } from './css-finite-decoder-contraction-replay.js';
import { finiteBitString } from './finite-connected-region-closeness.js';
export interface CssFiniteShadowContractionRequest {
  readonly shadow: Omit<CssFiniteShadowDecoderRequest, 'measuredSyndromes'>;
  readonly contraction: Omit<
    CssFiniteDecoderContractionRequest,
    'qubits' | 'checkRows' | 'decoder'
  >;
  readonly maxShadowReplayWork: number;
  readonly maxContractionReplayWork: number;
}
/** Generate and independently verify the complete finite binary shadow
 * decoder table, then test the distinct stabilizer-quotient contraction
 * premise on the same code. A concrete failure is a valid result. */
export function certifyCssFiniteShadowContraction(input: CssFiniteShadowContractionRequest) {
  const r = structuredClone(input),
    scope =
      'finite-binary-shadow-table-and-distinct-stabilizer-quotient-contraction-proofs' as const;
  const m = r.shadow.checkRows.length;
  if (!Number.isSafeInteger(m) || m < 1 || m > 14)
    throw new RangeError('Invalid finite shadow contraction syndrome dimension');
  const request = {
    ...r.shadow,
    measuredSyndromes: Array.from({ length: 2 ** m }, (_, i) => finiteBitString(i, m)),
  };
  const shadow = decodeCssFiniteShadow(request);
  if (shadow.certificate === null)
    return { status: 'shadow-table-withheld' as const, scope, certificate: null };
  const replay = verifyCssFiniteShadowDecoder(request, shadow, r.maxShadowReplayWork);
  if (replay.certificate === null)
    return { status: 'shadow-replay-withheld' as const, scope, certificate: null };
  const decoder = shadow.certificate.rows.map((x) => ({
    syndrome: x.measured,
    correction: x.dataCorrection,
  }));
  const q = { ...r.contraction, qubits: r.shadow.qubits, checkRows: r.shadow.checkRows, decoder };
  const contraction = certifyCssFiniteDecoderContraction(q);
  if (contraction.certificate === null)
    return { status: 'contraction-withheld' as const, scope, certificate: null };
  const checked = verifyCssFiniteDecoderContraction(q, contraction, r.maxContractionReplayWork);
  if (checked.certificate === null)
    return { status: 'contraction-replay-withheld' as const, scope, certificate: null };
  return {
    status:
      contraction.status === 'certified-finite-contraction'
        ? ('verified-finite-shadow-contraction' as const)
        : ('verified-finite-shadow-violation' as const),
    scope,
    certificate: {
      shadowModelDigest: replay.certificate.modelDigest,
      contractionModelDigest: checked.certificate.modelDigest,
      decoderRows: decoder.length,
      shadow,
      contraction,
      independentReplay: checked,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
