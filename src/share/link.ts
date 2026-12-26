/**
 * The link of a design shared for review (R34): konium.app/app/#share=<key>. The key is 20 random
 * bytes in the letters team keys are written in (src/vcs/keys.ts). What follows a # never leaves
 * the browser with a request, so the key reaches only whoever is given the link. From it, here
 * only: the token the service knows the share by, and the key everything is sealed with before it
 * is sent. The service sees the token and sealed bytes, and can read none of it.
 */
import { base32, unbase32 } from '../vcs/keys';

export const SHARE_HOME = 'https://konium.app/app/';
const LENGTH = 32;

/** A new share's key: 32 letters and digits. */
export const newShareKey = (): string => base32(crypto.getRandomValues(new Uint8Array(20)));
/** Its secret, for its owner's browser alone: what lets it be replaced, kept longer or stopped. */
export const newOwnerSecret = (): string => [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, '0')).join('');
export const shareLink = (key: string, home = SHARE_HOME): string => `${home}#share=${key}`;

/** The key in a link, or typed or pasted by itself (dashes, spaces and lower case taken; O for 0, I or L for 1); null: none. */
export function readShareKey(text: string): string | null {
  const m = /#(?:.*&)?share=([^&\s]+)/.exec(text), s = (m ? m[1]! : text).toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s.length === LENGTH && unbase32(s) ? s : null;
}

export interface ShareCrypto {
  token: string;
  /** A short name for it (not secret: from the token), to keep its things by in this browser. */
  id: string;
  seal(what: string, data: Uint8Array): Promise<Uint8Array>;
  open(what: string, data: Uint8Array): Promise<Uint8Array>;
}
const te = (s: string) => new TextEncoder().encode(s), hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

export async function shareCrypto(key: string): Promise<ShareCrypto> {
  const k = readShareKey(key);
  if (!k) throw new Error('That is not a link to a shared design');
  const base = await crypto.subtle.importKey('raw', unbase32(k)! as Uint8Array<ArrayBuffer>, 'HKDF', false, ['deriveBits', 'deriveKey']), salt = te('konium-share-1');
  const token = hex(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: te('auth') }, base, 256));
  const aes = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: te('enc') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return {
    token, id: hex(await crypto.subtle.digest('SHA-256', te(token))).slice(0, 12),
    // What it is (a design, a comment) is bound in, so that one can't be passed off as the other
    async seal(what, data) {
      const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te(what) }, aes, data as Uint8Array<ArrayBuffer>));
      const out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12);
      return out;
    },
    async open(what, data) {
      try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12), additionalData: te(what) }, aes, data.slice(12))); } catch { throw new Error('This can\'t be opened with the key in the link: it is damaged, or was not made with it'); }
    },
  };
}
