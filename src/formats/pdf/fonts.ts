/**
 * The faces a PDF is set in: Arimo, the metric twin of Arial, and Tinos, the twin of Times New
 * Roman, each regular and bold, in their Latin, Latin Extended, Cyrillic and Greek parts. They
 * travel inside the program compressed and are unpacked the first time a PDF is written, so they
 * cost nothing until then and need no connection.
 */
import type { PdfFonts } from './svgPdf';

async function gunzip(b64: string): Promise<Uint8Array> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const ds = new DecompressionStream('gzip');
  const w = ds.writable.getWriter();
  void w.write(bytes);
  void w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}

let got: Promise<PdfFonts> | null = null;
export function pdfFonts(): Promise<PdfFonts> {
  got ??= (async () => {
    const { faces } = await import('virtual:pdffonts');
    const all = (list: string[]) => Promise.all(list.map(gunzip));
    const [sans, sansBold, serif, serifBold] = await Promise.all([all(faces.sans), all(faces.sansBold), all(faces.serif), all(faces.serifBold)]);
    return { sans, sansBold, serif, serifBold };
  })();
  return got;
}
