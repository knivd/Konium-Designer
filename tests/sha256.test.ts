import { describe, expect, it } from 'vitest';
import { sha256, sha256Base64 } from '../src/core/sha256';

const hex = (b: Uint8Array): string => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');

describe('SHA-256 worked out by the program', () => {
  it('gives the standard\'s own examples', () => {
    expect(hex(sha256(new TextEncoder().encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hex(sha256(new Uint8Array(0)))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('agrees with the platform\'s digest at every length round a block\'s edge, and on a long text', async () => {
    const real = async (b: Uint8Array) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>)));
    for (const n of [1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 70_001]) {
      const b = new Uint8Array(n).map((_, i) => (i * 131 + n) & 255);
      expect(hex(sha256(b)), String(n)).toBe(await real(b));
    }
    const text = 'Konium Designer: µ, Ω, кирилица. '.repeat(400);
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    expect(sha256Base64(text)).toBe(btoa(String.fromCharCode(...d)));
  });
});
