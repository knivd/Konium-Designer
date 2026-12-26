/**
 * A shared design stopped by the service (for one that must not stand): node takedown.mjs "<its link>".
 * Asks for the SHARE_ADMIN secret set on the Worker; nothing is kept. See README.md, "Shared designs".
 */
import { createInterface } from 'node:readline/promises';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', link = process.argv[2] ?? '', key = (/#(?:.*&)?share=([0-9A-Za-z]{32})$/.exec(link.trim())?.[1] ?? '').toUpperCase();
if (!key) { console.error('Give the link in quotes: node takedown.mjs "https://konium.app/app/#share=..."'); process.exit(2); }
// (the key's 20 bytes, and from them the token the service knows the share by: src/share/link.ts)
const raw = []; let bits = 0, v = 0;
for (const c of key) { v = (v << 5) | ALPHABET.indexOf(c); bits += 5; if (bits >= 8) { raw.push((v >>> (bits - 8)) & 255); bits -= 8; } }
const te = (s) => new TextEncoder().encode(s), base = await crypto.subtle.importKey('raw', new Uint8Array(raw), 'HKDF', false, ['deriveBits']);
const token = Buffer.from(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: te('konium-share-1'), info: te('auth') }, base, 256)).toString('hex');
const ask = createInterface({ input: process.stdin, output: process.stdout }), admin = (await ask.question('SHARE_ADMIN: ')).trim(); ask.close();
const r = await fetch('https://konium.app/api/share', { method: 'DELETE', headers: { Authorization: `Bearer ${token}`, 'X-Share-Owner': admin } }), said = await r.json().catch(() => ({}));
console.log(r.ok ? 'Stopped: the design and its comments are deleted.' : `Not stopped (${r.status}): ${said.error ?? ''}`);
process.exit(r.ok ? 0 : 1);
