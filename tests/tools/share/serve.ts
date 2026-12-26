/** The service that keeps shared designs, over a real port with its stand-ins (tests/helpers/shareWorld.ts), for the walk in the browser and the guide's pictures: npx vite-node tests/tools/share/serve.ts -- PORT */
import { createServer } from 'node:http';
import { shareWorld } from '../../helpers/shareWorld';
const port = Number(process.argv.filter((a) => a !== '--').at(-1)), w = shareWorld();
createServer((q, r) => {
  const parts: Buffer[] = [];
  q.on('data', (b: Buffer) => parts.push(b));
  q.on('end', () => {
    w.clock.now = Date.now();
    const headers = Object.fromEntries(Object.entries(q.headers).filter(([k, v]) => typeof v === 'string' && !['host', 'connection', 'content-length', 'sec-fetch-dest'].includes(k))) as Record<string, string>;
    void w.f(`https://konium.app${q.url}`, { method: q.method, headers, body: parts.length ? new Uint8Array(Buffer.concat(parts)) : undefined }).then(async (a) => { r.writeHead(a.status, Object.fromEntries(a.headers)); r.end(Buffer.from(await a.arrayBuffer())); });
  });
}).listen(port, '127.0.0.1', () => console.log(`ready ${port}`));
// (whoever started it has gone: so does this)
process.stdin.on('end', () => process.exit(0)).resume();
