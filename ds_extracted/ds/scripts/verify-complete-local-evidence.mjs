import { verifyCompleteLocalEvidenceManifest } from './complete-local-evidence-manifest.mjs';
import { verifyCompleteLocalRunSemantics } from './complete-local-run-semantics.mjs';
const [root, expectedCommit, ...extra] = process.argv.slice(2);
if (!root || extra.length)
  throw new Error(
    'Usage: npm run verify:complete-local-evidence -- evidence-directory [expected-clean-commit]',
  );
try {
  const manifest = await verifyCompleteLocalEvidenceManifest(root, expectedCommit),
    semantics = await verifyCompleteLocalRunSemantics(root, manifest);
  console.log(JSON.stringify({ manifest, semantics }, null, 2));
  if (semantics.status !== 'verified-complete-local-run-semantics') process.exitCode = 1;
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 2;
}
