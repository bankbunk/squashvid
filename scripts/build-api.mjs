import { build } from 'esbuild';

await build({
  entryPoints: ['functions/_lib/vercel-entry.ts'],
  outfile: 'api/index.mjs',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  legalComments: 'none',
});
console.log('✓ bundled api/index.mjs');
