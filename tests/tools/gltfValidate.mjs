// gltfValidate.mjs NODE_MODULES file.glb [file.gltf ...]
//
// The Khronos glTF validator (the npm package gltf-validator, installed somewhere outside this
// repository: NODE_MODULES is that place's node_modules folder) over glTF files this program
// wrote. A line a file with the counts, then each kind of message once with how often it came.
// Exit 0 when no file has an error or a warning.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const [modules, ...files] = process.argv.slice(2);
if (!modules || !files.length) { console.error('gltfValidate.mjs NODE_MODULES file.glb [...]'); process.exit(2); }
const validator = createRequire(`${modules}/`)('gltf-validator');
let bad = 0;
for (const f of files) {
  const name = f.split('/').pop();
  const r = await validator.validateBytes(new Uint8Array(readFileSync(f)), { uri: name, maxIssues: 0 });
  const i = r.issues;
  const pictures = (r.info.resources ?? []).filter((x) => x.image).map((x) => `${x.mimeType} ${x.image.width}x${x.image.height}`).join(' ');
  console.log(`${name}: errors ${i.numErrors}, warnings ${i.numWarnings}, infos ${i.numInfos}, hints ${i.numHints}; ${r.info.totalVertexCount} vertices, ${r.info.totalTriangleCount} triangles, ${r.info.materialCount} materials, ${r.info.drawCallCount} draw calls${pictures ? `; ${pictures}` : ''}`);
  const seen = new Map();
  for (const m of i.messages) seen.set(m.code, (seen.get(m.code) ?? 0) + 1);
  for (const [code, n] of seen) { const m = i.messages.find((x) => x.code === code); console.log(`   ${code} x${n}: ${m.message} (${m.pointer})`); }
  if (i.numErrors || i.numWarnings) bad++;
}
process.exit(bad ? 1 : 0);
