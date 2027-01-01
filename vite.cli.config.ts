import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';
import { deflateRawSync, gzipSync } from 'node:zlib';
import { cmapsPlugin } from './vite.config';
// @ts-expect-error a build tool in plain JavaScript, shared with the app's build and the tests
import { builtInByHand, noticeFor, ownLicence, packageOf } from './tests/tools/notices.mjs';
// @ts-expect-error a build tool in plain JavaScript, shared with the app's build
import { PDF_FONT_PACKAGES, pdfFontsPlugin } from './tests/tools/vitePdfFonts.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
const [year, build] = pkg.version.split('.');
const appVersion = `${year}.${String(build ?? 0).padStart(3, '0')}`;
const bundled = new Set<string>();

/**
 * The command-line tool: the program's own source (src/cli/main.ts and all it calls) as one file
 * for Node, dist/download/konium-cli.mjs, written beside the app's build (which empties dist
 * first, so this runs after it). Nothing is left outside the file but Node's own modules.
 *
 * One thing the app packs in for its window is left out, with a stand-in in its place: the enclosure designer's solid kernel. The parts
 * of the circuit blocks are in it ("make" draws with them), and pdf.js in its build for Node ("schematic" reads PDFs with it).
 */
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(appVersion) },
  publicDir: false,
  plugins: [preact(), pdfFontsPlugin(import.meta.url), cmapsPlugin(), {
    // (a window's workers each bring a second copy of what they run; Node has no Worker of that kind, and the work is done without one)
    name: 'konium-cli-no-workers', enforce: 'pre',
    resolveId(id) { return id.endsWith('?worker&inline') ? '\0virtual:no-worker' : null; },
    load(id) { return id === '\0virtual:no-worker' ? 'export default function () { throw new Error("No workers in the command-line tool"); }' : null; },
  }, {
    name: 'konium-cli-left-out',
    resolveId(id) { return id === 'virtual:pdfjs' || id === 'virtual:manifold' || id === 'virtual:blockparts' ? `\0${id}` : null; },
    load(id) {
      // (the build of pdf.js for Node: published schematics are read here too)
      if (id === '\0virtual:pdfjs') { const pack = (f: string) => JSON.stringify(gzipSync(readFileSync(new URL(`./node_modules/pdfjs-dist/legacy/build/${f}`, import.meta.url)), { level: 9 }).toString('base64')); return `export const main = ${pack('pdf.min.mjs')};\nexport const worker = ${pack('pdf.worker.min.mjs')};\nexport const legacy = true;\n`; }
      if (id === '\0virtual:blockparts') { const pack = (f: string) => JSON.stringify(deflateRawSync(readFileSync(new URL(`./src/design/parts/Circuit Blocks.${f}`, import.meta.url)), { level: 9 }).toString('base64')); return `export const schlib = ${pack('SchLib')};\nexport const pcblib = ${pack('PcbLib')};\n`; }
      if (id === '\0virtual:manifold') return 'export default function () { throw new Error("The enclosure designer\'s solids are not part of the command-line tool"); }\nexport const wasmGz = "";';
      return null;
    },
  }, {
    // The file says what it is at its head, and carries its licence and the notices of what is built in at its end
    // (node konium-cli.mjs licences prints them).
    name: 'konium-cli-notices',
    moduleParsed(info) { const p = packageOf(info.id) as string; if (p) bundled.add(p); },
    generateBundle(_options, bundle) {
      const root = fileURLToPath(new URL('.', import.meta.url));
      const chunk = Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry);
      if (!chunk || chunk.type !== 'chunk') throw new Error('konium-cli-notices: the file is not there to take its notices');
      const list = [ownLicence(root), ...[...[...new Set([...bundled, ...(PDF_FONT_PACKAGES as string[])])].map((n) => noticeFor(root, n)), ...builtInByHand()].sort((a, b) => a.name.localeCompare(b.name))] as { name: string; version: string; licence: string; text: string }[];
      for (const need of ['preact', 'clipper-lib']) if (!list.some((n) => n.name === need)) throw new Error(`konium-cli-notices: ${need} is built in and its notice is missing`);
      const text = list.map((n) => `${'='.repeat(78)}\n${n.name}${n.version ? ` ${n.version}` : ''} (${n.licence})\n${'='.repeat(78)}\n${n.text}`).join('\n\n').replace(/\*\//g, '* /');
      const head = [
        '#!/usr/bin/env node',
        `// Konium Designer ${appVersion}, command-line tool: node konium-cli.mjs --help. https://konium.app`,
        '// Copyright (C) 2026 Konstantin Dimitrov. Free software under the GNU General Public License, version 3 or later; no warranty.',
        '// Source: https://github.com/knivd/Konium-Designer. The licence and the notices of the software built in are at the end of this file.',
      ].join('\n');
      chunk.code = `${head}\n${chunk.code.replace(/^#!.*\n/, '')}\n/*! Third-party software and licence\n${text}\n*/\n`;
    },
  }],
  build: {
    ssr: 'src/cli/main.ts', outDir: 'dist/download', emptyOutDir: false, target: 'node22', minify: 'esbuild',
    rollupOptions: { output: { format: 'es', entryFileNames: 'konium-cli.mjs', inlineDynamicImports: true } },
  },
  ssr: { noExternal: true },
});
