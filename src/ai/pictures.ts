/** Pictures in a job's message (src/ai/jobs.ts and the jobs that have a file of their own). */
import type { Part, Picture } from './jobs';

/** Pictures a job takes at most, and the size of each (data URL characters). */
export const MAX_PICTURES = 6, MAX_PICTURE = 4_000_000;
const PICTURE_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/** The user message: text, then each picture after its page number (pictures checked: data URLs of images only). */
export function withPictures(text: string, pictures: Picture[] | undefined): string | Part[] {
  const list = (pictures ?? []).slice(0, MAX_PICTURES);
  if (!list.length) return text;
  const parts: Part[] = [{ type: 'text', text }];
  for (const p of list) {
    if (typeof p?.url !== 'string' || p.url.length > MAX_PICTURE || !PICTURE_URL.test(p.url)) throw new Error('A picture isn\'t an image');
    const label = typeof p.label === 'string' ? p.label.trim().slice(0, 80) : '';
    parts.push({ type: 'text', text: `Picture of page ${Math.round(Number(p.page)) || '?'}${label ? `: ${label}` : ''}:` }, { type: 'image_url', image_url: { url: p.url } });
  }
  return parts;
}
