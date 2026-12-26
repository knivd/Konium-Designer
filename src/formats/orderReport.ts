/** Ready to Order's report (26.273): one page to keep beside the files sent, or to hand to whoever orders. */
import { NO_SCRIPT } from '../core/reportHtml';
import { locale } from '../core/locale';
import { count } from '../core/words';
import { FAB_HOUSES } from '../model/fabSets';
import { boardSize, orderVerdict, type OrderIn, type OrderRow, type OrderState } from '../model/orderCheck';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const STATE_WORDS: Record<OrderState, string> = { pass: 'Passed', look: 'To look at', stop: 'To put right' };
const MOST = 200;

export function orderReportHtml(o: { board: string; run: OrderIn; rows: OrderRow[]; looked: ReadonlySet<string>; notes: string[]; files: { name: string; size: number; sha256: string }[]; when: Date; version: string }): string {
  const { setup, doc } = o.run, v = orderVerdict(o.rows, o.looked), size = boardSize(doc), mm = (n: number) => String(+n.toFixed(2));
  const facts: [string, string][] = [['Board', o.board], ['Date', o.when.toLocaleString(locale())], ['Board house', FAB_HOUSES.find((h) => h.id === setup.house)?.label ?? setup.house],
    ['Order', `${count(setup.boards, 'board')}, ${setup.assembly ? 'assembled' : 'bare'}${setup.variant ? `, variant ${setup.variant}` : ''}`],
    ['Size', size ? `${mm(size.w)} × ${mm(size.h)} mm` : 'no board shape'], ['Copper layers', String(doc.board.copperStack.length)]];
  return `<!doctype html><html lang="en-GB"><head><meta charset="utf-8">${NO_SCRIPT}<title>Ready to Order: ${esc(o.board)}</title><style>
body{font:13px Arial,sans-serif;color:#000;background:#fff;margin:16px;max-width:900px}h1{font-size:20px;color:#1a4b8c}h2{font-size:15px;margin:18px 0 6px}
table{border-collapse:collapse;margin:10px 0;width:100%}td,th{border:1px solid #c8c8c8;padding:3px 8px;text-align:left;vertical-align:top}th{background:#e8edf3}
.hdr{width:auto}.hdr td{border:0;padding:1px 16px 1px 0}.state{white-space:nowrap;width:90px}.pass{color:#176b2c}.look{color:#8a5200}.stop{color:#b00}.sum{font:11px monospace;word-break:break-all}
.end{font-size:15px;font-weight:bold;padding:8px 10px;border:1px solid}ul{margin:4px 0 0 18px;padding:0}
</style></head><body>
<h1>Ready to Order</h1>
<table class="hdr">${facts.map(([k, t]) => `<tr><td>${k}:</td><td>${esc(t)}</td></tr>`).join('')}</table>
<p class="end ${v.stops ? 'stop' : v.looks ? 'look' : 'pass'}">${esc(v.says)}.</p>
<table><tr><th>Check</th><th>Result</th><th>What was found</th></tr>
${o.rows.map((r) => `<tr><td>${esc(r.title)}</td><td class="state ${r.state}">${STATE_WORDS[r.state]}${r.state === 'look' && o.looked.has(r.id) ? '<br>(looked at)' : ''}</td><td>${esc(r.says)}${r.findings.length ? `<ul>${r.findings.slice(0, MOST).map((f) => `<li>${esc(f.message)}</li>`).join('')}${r.findings.length > MOST ? `<li>and ${r.findings.length - MOST} more</li>` : ''}</ul>` : ''}</td></tr>`).join('\n')}
</table>
${o.notes.length ? `<h2>Notes on the files</h2><ul>${o.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
<h2>Files</h2>
<table><tr><th>File</th><th>Bytes</th><th>SHA-256</th></tr>${o.files.map((f) => `<tr><td>${esc(f.name)}</td><td>${f.size.toLocaleString(locale())}</td><td class="sum">${f.sha256}</td></tr>`).join('')}</table>
<p>Made by Konium Designer ${esc(o.version)}. It says what the program checked in the design as it stood; the board house's own check of the files comes after it.</p>
</body></html>`;
}
