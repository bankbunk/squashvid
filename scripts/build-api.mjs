import { build } from 'esbuild';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Derive deterministic BUILD_ID from Vite's compiled dist/index.html asset hashes
// so frontend HTML, /version.json, and API X-Squash-Build header always match 1:1.
const distHtmlPath = path.resolve('dist', 'index.html');
let buildId = 'dev';
if (fs.existsSync(distHtmlPath)) {
  const rawHtml = fs.readFileSync(distHtmlPath, 'utf8');
  const cleanHtml = rawHtml.replace(/\s*<meta\s+name="squash-build"[^>]*>\s*/i, '\n');
  const assetRefs = Array.from(cleanHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/gi), (m) => m[1]).sort();
  const seed = assetRefs.length > 0 ? assetRefs.join('|') : cleanHtml;
  buildId = crypto.createHash('sha256').update(seed).digest('hex').slice(0, 12);

  const injected = cleanHtml.replace(
    /<\/head>/i,
    `    <meta name="squash-build" content="${buildId}" />\n  </head>`,
  );
  fs.writeFileSync(distHtmlPath, injected, 'utf8');
  fs.writeFileSync(
    path.resolve('dist', 'version.json'),
    JSON.stringify({ build: buildId }) + '\n',
    'utf8',
  );
}

await build({
  entryPoints: ['functions/_lib/vercel-entry.ts'],
  outfile: 'api/index.mjs',
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  legalComments: 'none',
  define: {
    __SQUASH_BUILD_ID__: JSON.stringify(buildId),
  },
});
console.log(`✓ bundled api/index.mjs (build ${buildId})`);
