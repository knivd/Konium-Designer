/** The faces PDFs are set in, packed into the build (tests/tools/vitePdfFonts.mjs): each TrueType file gzipped, in base64. */
declare module 'virtual:pdffonts' {
  export const faces: { sans: string[]; sansBold: string[]; serif: string[]; serifBold: string[] };
}
