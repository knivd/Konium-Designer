/** Write the sample that can be ordered into a folder: npx vite-node tests/tools/order/main.ts -- OUT (tests/tools/smoke.py and the guide's pictures). */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { orderSample } from './sample';
const out = process.argv.filter((a) => a !== '--').at(-1)!;
mkdirSync(out, { recursive: true });
for (const f of await orderSample()) writeFileSync(join(out, f.name), f.bytes);
console.log(out);
