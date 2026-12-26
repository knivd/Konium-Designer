/** 26.272: File › Save As says what a sheet template is saved as. */
import { describe, expect, it } from 'vitest';
import { saveTypes } from '../src/app/dialogs/SaveAs';
import { newSchDoc } from '../src/formats/altium/schdoc';
import type { OpenDoc } from '../src/app/state';

describe('Save As types (26.272)', () => {
  it('a sheet is a .SchDoc, a template a .SchDot, binary or ASCII', () => {
    const types = (name: string) => saveTypes({ name, doc: newSchDoc(name) } as unknown as OpenDoc).map((t) => t.label);
    expect(types('Sheet1.SchDoc')).toEqual(['Advanced Schematic binary (*.SchDoc)', 'Advanced Schematic ascii (*.SchDoc)']);
    expect(types('House.SchDot')).toEqual(['Advanced Schematic template binary (*.SchDot)', 'Advanced Schematic template ascii (*.SchDot)']);
  });
});
