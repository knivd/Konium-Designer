/** The character tables that pdf.js asks for when a PDF names an East Asian font without carrying it: those Konium has inside (vite.config.ts). */
export class InsideData {
  async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const name = filename.replace(/\.bcmap$/, ''), { maps } = await import('virtual:pdfcmaps'), b64 = kind === 'cMapUrl' ? maps[name] : undefined;
    if (!b64) throw new Error(`${filename} isn't inside`); const bin = atob(b64), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out;
  }
}
