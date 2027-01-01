"""Writes what train.py learnt as src/schread/letters.data.ts: python3 export.py IN.pt OUT.ts [CHECK.json, a strip and what comes out of it]"""
import base64, json, struct, sys
import numpy as np
import torch
from train import Reader
import gen

m = Reader(); m.load_state_dict(torch.load(sys.argv[1])); m.eval(); out = bytearray([9])
for l in [m.a, m.b, m.c, m.d, m.e, *m.r, m.o]:
    if isinstance(l, torch.nn.Conv2d): w, b = l.weight.data, l.bias.data
    else: c, n = l[0], l[1]; g = n.weight.data / torch.sqrt(n.running_var + n.eps); w, b = c.weight.data * g[:, None, None, None], n.bias.data - n.running_mean * g
    w, b = w.numpy(), b.numpy(); s = np.abs(w).reshape(len(w), -1).max(1) / 127 + 1e-12; out += struct.pack('<HHBB', *w.shape); out += b''.join(struct.pack('<ff', a, c) for a, c in zip(s, b)); out += np.round(w / s[:, None, None, None]).astype(np.int8).tobytes()
open(sys.argv[2], 'w').write("/** What the letter reader has learnt (tests/tools/letters: train.py, export.py): made, not written by hand. */\nexport const WEIGHTS = '" + base64.b64encode(bytes(out)).decode() + "';\n"); print(len(out), 'bytes')
if len(sys.argv) > 3:
    k = gen.Maker(77); l = []
    for _ in range(300):
        x, t = k.one(); x = x[:, :x.shape[1] // 2 * 2]
        with torch.no_grad(): o = m(torch.from_numpy(x.copy())[None, None])[0]
        l.append({'text': t, 'width': x.shape[1], 'data': [round(float(v), 3) for v in x.reshape(-1)], 'best': o.argmax(0).tolist()})
    json.dump(l, open(sys.argv[3], 'w'))
