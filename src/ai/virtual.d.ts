/** pdf.js's two modules, gzip-compressed and base64-encoded at build time (vite.config.ts). */
declare module 'virtual:pdfjs' {
  export const main: string;
  export const worker: string;
  /** The build for Node (the command-line tool's). */
  export const legacy: boolean;
}
/** Character tables of pdf.js for East Asian fonts, base64 (vite.config.ts). */
declare module 'virtual:pdfcmaps' {
  export const maps: Record<string, string>;
}
