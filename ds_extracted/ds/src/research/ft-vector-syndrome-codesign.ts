import {
  certifyFtVectorSyndromeLayout,
  type FtVectorSyndromeLayoutRequest,
} from './ft-vector-syndrome-layout.js';
import { optimizeFtVectorLaneAlignment } from './ft-vector-lane-alignment.js';
export interface FtVectorSyndromeCodesignRequest extends FtVectorSyndromeLayoutRequest {
  readonly maximumLayoutWords: number;
}
/** Compare two complete, independently replayed designs. Alignment count
 * is not a surrogate for the actual resulting XOR group and word counts. */
export function compareFtVectorSyndromeCodesign(input: FtVectorSyndromeCodesignRequest) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.maximumLayoutWords) ||
    r.maximumLayoutWords < 1 ||
    r.maximumLayoutWords > r.maximumWords
  )
    throw new RangeError('Invalid bounded vector syndrome codesign word cap');
  const { maximumLayoutWords, ...base } = r;
  const alignment = optimizeFtVectorLaneAlignment(r);
  const scope =
    'finite-two-design-syndrome-layout-codesign-by-actual-word-and-group-counts' as const;
  if (alignment.certificate === null)
    return { status: 'source-capacity-refused' as const, scope, certificate: null };
  const designs = [
    { id: 'original' as const, result: certifyFtVectorSyndromeLayout(base) },
    {
      id: 'lane-aligned' as const,
      result: certifyFtVectorSyndromeLayout({ ...base, witness: alignment.certificate.witness }),
    },
  ];
  if (designs.some((d) => d.result.status === 'budget-exhausted'))
    return { status: 'layout-budget-exhausted' as const, scope, certificate: null };
  const admitted = designs
    .flatMap((d) => {
      const c = d.result.certificate;
      return c === null || c.layout.wordCount > maximumLayoutWords
        ? []
        : [
            {
              id: d.id,
              certificate: c,
              words: c.layout.wordCount,
              xorGroups: c.layout.sourceGroups,
            },
          ];
    })
    .sort(
      (a, b) => a.words - b.words || a.xorGroups - b.xorGroups || (a.id === 'original' ? -1 : 1),
    );
  return {
    status:
      admitted.length === 0
        ? ('no-admitted-declared-design' as const)
        : ('selected-declared-design' as const),
    scope,
    certificate: {
      sourceModelDigest: alignment.certificate.sourceModelDigest,
      alignment: {
        baseline: alignment.certificate.baselineAligned,
        maximum: alignment.certificate.maximumAligned,
      },
      designs: designs.map((d) => ({
        id: d.id,
        status: d.result.status,
        words: d.result.certificate?.layout.wordCount ?? null,
        xorGroups: d.result.certificate?.layout.sourceGroups ?? null,
      })),
      selected: admitted[0] ?? null,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
