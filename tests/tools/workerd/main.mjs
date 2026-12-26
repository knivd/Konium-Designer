/**
 * The library's service, and the one that keeps shared designs, in Cloudflare's own runtime (workerd), as the site runs them: what Node lets pass
 * and Cloudflare refuses shows here (26.248's add-ons did: "Illegal invocation"). GitHub and the mail are
 * the tests' stand-ins. To run whenever cloudflare/ changes, before a public release:
 *
 *   MINIFLARE=<a node_modules folder with miniflare 4 in it> node tests/tools/workerd/main.mjs
 */
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
const root = fileURLToPath(new URL('../../../', import.meta.url)), need = createRequire(join(process.env.MINIFLARE ?? join(root, 'node_modules'), 'x.js'));
const { Miniflare, Response: Answer } = need('miniflare'), { build } = createRequire(join(root, 'package.json'))('esbuild');
// (the PDF's fonts are packed by Vite; nothing here draws text)
const noFonts = { name: 'no-pdf-fonts', setup(b) { b.onResolve({ filter: /^virtual:pdffonts$/ }, () => ({ path: 'fonts', namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export const faces = {};' })); } };
const bundle = async (entry, more) => (await build({ entryPoints: [join(root, entry)], bundle: true, format: 'esm', write: false, target: 'es2022', logLevel: 'error', plugins: [noFonts], alias: { '@': join(root, 'src') }, ...more })).outputFiles[0].text;
const dir = mkdtempSync(join(tmpdir(), 'workerd-'));
let bad = 0, steps = 0;
try {
  writeFileSync(join(dir, 'flow.mjs'), await bundle('tests/tools/workerd/flow.ts', { platform: 'node', loader: { '.css': 'empty' }, define: { __APP_VERSION__: '"26.261"', 'import.meta.env.PROD': 'false', 'import.meta.env.DEV': 'false' } }));
  const { flow, world, ENV } = await import(pathToFileURL(join(dir, 'flow.mjs')).href), w = world();
  const mf = new Miniflare({
    modules: true, script: await bundle('cloudflare/library/src/index.ts', { external: ['cloudflare:workers'] }), compatibilityDate: '2025-09-01',
    durableObjects: { STORE: { className: 'Store', useSQLite: true }, ORGS: { className: 'Org', useSQLite: true } },
    bindings: { ...ENV, LIBRARY_BRANCH: 'main', SITE: 'https://konium.app', FETCH_PER_DAY: '500', PAGE_PER_DAY: '2000', PUBLISH_PER_DAY: '20', SIGNIN_PER_HOUR: '5' },
    async outboundService(req) {
      const body = req.method === 'GET' ? undefined : new Uint8Array(await req.arrayBuffer()), r = await (0, w.fetchFn)(req.url, { method: req.method, headers: { Authorization: req.headers.get('Authorization') ?? '' }, body: body && new TextDecoder().decode(body) });
      return new Answer(new Uint8Array(await r.arrayBuffer()), { status: r.status, headers: Object.fromEntries(r.headers) });
    },
  });
  const f = async (url, init = {}) => { const r = await mf.dispatchFetch(String(url), { ...init, headers: { 'CF-Connecting-IP': '203.0.113.7', ...init.headers } }); return new Response(new Uint8Array(await r.arrayBuffer()), { status: r.status, headers: Object.fromEntries(r.headers) }); };
  try { await flow(f, w, (step, right, what) => { steps++; if (!right) bad++; console.log(right ? 'ok  ' : 'FAIL', step, what ? `(${what.slice(0, 160)})` : ''); }); }
  catch (e) { bad++; console.log('FAIL', e.message); }
  await mf.dispose();
  // The version control Worker: designs shared for review (R34)
  writeFileSync(join(dir, 'share.mjs'), await bundle('tests/tools/workerd/share.ts', { platform: 'node', define: { __APP_VERSION__: '"26.273"', 'import.meta.env.PROD': 'false', 'import.meta.env.DEV': 'false' } }));
  const { shareFlow } = await import(pathToFileURL(join(dir, 'share.mjs')).href);
  const vcs = new Miniflare({
    modules: true, script: await bundle('cloudflare/vcs/src/index.ts', { external: ['cloudflare:workers'] }), compatibilityDate: '2025-09-01', bindings: { SALT: 'pepper' }, r2Buckets: ['STORE'],
    durableObjects: { LEDGER: { className: 'Ledger', useSQLite: true }, SHARES: { className: 'Share', useSQLite: true } },
  });
  const g = async (url, init = {}) => { const r = await vcs.dispatchFetch(String(url), { method: init.method, headers: { 'CF-Connecting-IP': '203.0.113.7', ...init.headers }, body: init.body }); return new Response(new Uint8Array(await r.arrayBuffer()), { status: r.status, headers: Object.fromEntries(r.headers) }); };
  try { await shareFlow(g, (step, right, what) => { steps++; if (!right) bad++; console.log(right ? 'ok  ' : 'FAIL', step, what ? `(${what.slice(0, 160)})` : ''); }, async () => (await (await vcs.getR2Bucket('STORE')).list()).objects.map((o) => o.key)); }
  catch (e) { bad++; console.log('FAIL', e.stack); }
  await vcs.dispose();
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`${steps - bad}/${steps} right`); process.exit(bad ? 1 : 0);
