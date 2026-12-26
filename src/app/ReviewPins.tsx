/** The comments' pins over a sheet or a board (R34): a number at each place, moved with the view; a click on one brings its comment up in the Comments panel. */
import { useEffect, useRef } from 'preact/hooks';
import { showPanel } from './dock/store';
import { pickedComment, pinsOn, pinsTick } from './shares';
import type { OpenDoc } from './state';

export function ReviewPins({ od }: { od: OpenDoc }) {
  void pinsTick.value;
  const ref = useRef<HTMLDivElement>(null), pins = pinsOn(od), now = useRef(pins);
  now.current = pins;
  useEffect(() => {
    let v = od.editor?.viewport ?? null, stop = () => undefined as void, tries = 0;
    const place = () => {
      const el = ref.current, vp = od.editor?.viewport;
      if (!el || !vp) return;
      now.current.forEach((p, i) => { const b = el.children[i] as HTMLElement | undefined; if (!b) return; const s = vp.cam.toScreen(p.at); b.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px)`; });
    };
    // (the editor's view is made when its host is in the page: a moment after this)
    const start = () => { v = od.editor?.viewport ?? null; if (!v) { if (tries++ < 40) setTimeout(start, 50); return; } const w = v; w.onRender.add(place); stop = () => { w.onRender.delete(place); }; place(); };
    start();
    return () => { tries = 99; stop(); };
  }, [od.id, pins.map((p) => `${p.comment.id}:${p.at.x}:${p.at.y}`).join('|')]);
  return (
    <div class="rv-pins" ref={ref}>
      {pins.map(({ comment: c }) => (
        <button key={c.id} class={`rv-pin${c.done ? ' done' : ''}${pickedComment.value === c.id ? ' on' : ''}`} title={`${c.by.name || 'Somebody'}: ${c.text.slice(0, 200)}`} aria-label={`Comment ${c.no}`}
          onClick={() => { pickedComment.value = c.id; showPanel('comments'); }}><span>{c.no}</span></button>
      ))}
    </div>
  );
}
