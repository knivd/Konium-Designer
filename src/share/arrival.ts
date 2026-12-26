/**
 * A link to a shared design the program was opened with (konium.app/app/#share=...): its key is
 * taken out of the address before anything of the page can connect to anywhere (startConnections
 * in platform/network.ts calls this first), and kept here alone. A browser never sends what follows
 * a # with a request, but a script on the page can read it, and the one that counts the website's
 * visits does unless it is told not to: so the address is cleaned before that script is asked for,
 * such a visit is not counted, and the script is told to leave that part of an address alone.
 */
import { readShareKey } from './link';

let key: string | null = null;
export function takeSharedLink(): void {
  if (typeof location === 'undefined' || !/[#&]share=/.test(location.hash)) return;
  key = readShareKey(location.hash) ?? '';
  history.replaceState(history.state, '', location.pathname + location.search);
}
/** The key it came with; '': something that looks like a link and is none; null: opened without one. */
export const sharedAtStart = (): string | null => key;
