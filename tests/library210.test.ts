/**
 * 26.210, the parts library's release: the example part (a made-up regulator that every copy of
 * Konium Designer has, to try the shelf with) is refused by the libraries, in the program before it
 * sends and by the service whatever is sent to it.
 */
import { describe, expect, it } from 'vitest';
import { examplePart, EXAMPLE_PART } from '../src/model/partExample';
import { EXAMPLE_MAKER, recordProblems } from '../src/model/worldLibrary';
import { askSignIn, publishProblems } from '../src/platform/libraryService';
import { FEATURES, STAGE, featureOn } from '../src/core/release';

describe('the example part and the libraries (26.210)', () => {
  it('is refused as it comes, in words that say why', () => {
    const p = examplePart('26.210');
    expect(EXAMPLE_MAKER.test(EXAMPLE_PART.maker)).toBe(true);
    expect(recordProblems(p.record)).toEqual(['It is the example part, made up to try the shelf with: no such part exists, so the library does not take it']);
    expect(publishProblems(p)).toContain('It is the example part, made up to try the shelf with: no such part exists, so the library does not take it');
  });
  it('is known by its maker: the same part under a real maker\'s name has nothing against it, and a real part is not taken for an example', () => {
    const p = examplePart('26.210');
    expect(recordProblems({ ...p.record, maker: 'Konium Test Parts' })).toEqual([]);
    expect(recordProblems({ ...p.record, maker: 'Example Semiconductor' })).toEqual([]);
    expect(recordProblems({ ...p.record, mpn: 'ABC123', maker: 'Somebody (Example)' })).toHaveLength(1);
  });
});

describe('the code that goes with the mailed link (26.210)', () => {
  it('reaches the program with the ticket: four digits, or nothing from a service that gives none', async () => {
    const service = (pin: unknown) => (async () => new Response(JSON.stringify({ ticket: 'ab'.repeat(16), minutes: 15, ...(pin === undefined ? {} : { pin }) }), { status: 200, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch;
    expect(await askSignIn('ada@example.org', service('0042'))).toEqual({ ticket: 'ab'.repeat(16), minutes: 15, pin: '0042' });
    expect((await askSignIn('ada@example.org', service(undefined))).pin).toBe('');
    expect((await askSignIn('ada@example.org', service('<b>1</b>'))).pin).toBe('');
    expect((await askSignIn('ada@example.org', service(4821))).pin).toBe('');
  });
});

describe('the parts library is switched on (R21, 26.210)', () => {
  it('is of this release\'s stage', () => {
    expect(STAGE).toBeGreaterThanOrEqual(21);
    expect(FEATURES.partsLibrary.stage).toBe(21);
    expect(featureOn('partsLibrary')).toBe(true);
  });
});
