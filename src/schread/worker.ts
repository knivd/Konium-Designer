/** Pages read beside the window, so that it goes on answering: one message a page, the reading or what went wrong back. A page that is a picture is made into ink first. */
import { readPage } from './read';
import { scanPage, type ToScan } from './scan';
import type { Ink } from './ink';
import type { Marks } from './marks';

type Ask = { ink: Ink; page: number; known: { marks: Marks | null; nets: Set<string> } } | ToScan;
self.onmessage = (e: MessageEvent<Ask>) => {
  const say = (m: unknown) => (self as unknown as Worker).postMessage(m), q = e.data;
  try { say({ done: 'page' in q ? readPage(q.ink, q.page, q.known) : scanPage(q, (share) => say({ share })) }); } catch (x) { say({ error: x instanceof Error ? x.message : String(x) }); }
};
