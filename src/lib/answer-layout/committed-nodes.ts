// The layout nodes this instance has committed under `public/.well-known/layouts/`
// (LAYOUT-WEB W4 P2, ruling D4 = A), as build-time imports.
//
// WRITTEN BY `scripts/publish-layout.ts --apply`, which adds one import per node
// document it writes; a node file is never removed, so its id stays resolvable.
// Nothing reads `public/.well-known/layouts/` from disk at run time: Next.js
// bundles each JSON document into the server's module graph at build, as it
// bundles the trust registry (`src/lib/evidence/verify.ts`).
//
// The list holds node documents (the §9.4 view with the package inline). The
// sibling `<nodeId>.proofs.json` files are not imported: nothing on the site
// reads them; they are for verifiers outside it.

import node0 from '../../../public/.well-known/layouts/770ed52e2abfc0c7d4626953c9f715c11a50e63bd911fa2bed56b77a76fe0ee7.json' with { type: 'json' };
import node1 from '../../../public/.well-known/layouts/a379f5fa3fa166984ae2593e9fdf5603ab95b4ee8dd65b1c77d5a0739c0503cb.json' with { type: 'json' };
import node2 from '../../../public/.well-known/layouts/c1ed395142ed4c8be33f39608d2c89ca42c95f7f57db676727892ea5bf06c4b2.json' with { type: 'json' };

export const COMMITTED_LAYOUT_DOCUMENTS: readonly unknown[] = [
  node0,
  node1,
  node2,
];
