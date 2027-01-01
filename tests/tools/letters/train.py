"""Teaches the letter reader (src/schread/letters.ts) on words that gen.py makes: python3 train.py OUT.pt [steps] [from.pt]"""
import queue, sys, time
import multiprocessing as mp
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
import gen

N = len(gen.CHARS) + 1  # 0 is "nothing here"


def conv(a, b, k, p=0, d=1): return nn.Sequential(nn.Conv2d(a, b, k, padding=p, dilation=d, bias=False), nn.BatchNorm2d(b))


class Reader(nn.Module):
    def __init__(self):
        super().__init__(); self.a = conv(1, 16, 3, 1); self.b = conv(16, 32, 3, 1); self.c = conv(32, 48, 3, 1); self.d = conv(48, 72, 3, 1); self.e = conv(72, 96, (4, 1)); self.r = nn.ModuleList([conv(96, 96, (1, 3), (0, k), (1, k)) for k in (1, 2, 4)]); self.o = nn.Conv2d(96, N, 1)

    def forward(self, x):
        x = F.max_pool2d(F.relu(self.a(x)), 2); x = F.max_pool2d(F.relu(self.b(x)), (2, 1)); x = F.max_pool2d(F.relu(self.c(x)), (2, 1)); x = F.relu(self.d(x)); x = F.relu(self.e(x))
        for r in self.r: x = F.relu(x + r(x))
        return self.o(x)[:, :, 0]


def maker(q, seed):
    torch.set_num_threads(1); m = gen.Maker(seed)
    while True:
        l = sorted((m.one() for _ in range(480)), key=lambda s: s[0].shape[1]); l = [s for s in l if s[0].shape[1] <= 520]; k = [l[i:i + 48] for i in range(0, len(l) - 47, 48)]; np.random.shuffle(k)
        for b in k: q.put(pack(b))


def pack(b):
    w = max(8, (max(s[0].shape[1] for s in b) + 1) // 2 * 2); x = np.zeros((len(b), 1, gen.HIGH, w), np.float32)
    for i, (a, _) in enumerate(b): x[i, 0, :, :a.shape[1]] = a
    return x, [t for _, t in b], [max(1, s[0].shape[1] // 2) for s in b]


def read(o):
    out = []
    for r in o.argmax(1).tolist():
        t = ''; was = 0
        for c in r:
            if c and c != was: t += gen.CHARS[c - 1]
            was = c
        out.append(t)
    return out


if __name__ == '__main__':
    steps = int(sys.argv[2]) if len(sys.argv) > 2 else 24000; torch.manual_seed(1); m = Reader()
    if len(sys.argv) > 3: m.load_state_dict(torch.load(sys.argv[3]))
    q = mp.Queue(40); seed = int(time.time()) % 100000; ps = [mp.Process(target=maker, args=(q, seed + i), daemon=True) for i in range(1)]; [p.start() for p in ps]
    top = 1.2e-3 if len(sys.argv) > 3 else 3e-3; opt = torch.optim.AdamW(m.parameters(), lr=top, weight_decay=1e-3); sch = torch.optim.lr_scheduler.OneCycleLR(opt, top, total_steps=steps, pct_start=.08); t0 = time.time(); run = right = seen = 0
    print(sum(p.numel() for p in m.parameters()), 'numbers', flush=True); index = {c: i + 1 for i, c in enumerate(gen.CHARS)}
    for s in range(1, steps + 1):
        x, t, n = q.get(); o = m(torch.from_numpy(x)); y = torch.tensor([index[c] for w in t for c in w]); loss = F.ctc_loss(F.log_softmax(o, 1).permute(2, 0, 1), y, torch.tensor([min(k, o.shape[2]) for k in n]), torch.tensor([len(w) for w in t]), zero_infinity=True)
        opt.zero_grad(); loss.backward(); nn.utils.clip_grad_norm_(m.parameters(), 5); opt.step(); sch.step(); run += loss.item()
        if s % 10 == 0: g = read(o); right += sum(a == b for a, b in zip(g, t)); seen += len(t)
        if s % 500 == 0: print(s, f'{run / 500:.4f}', f'words right {100 * right / seen:.1f}%', f'{time.time() - t0:.0f}s', [(a, b) for a, b in zip(g, t) if a != b][:4], flush=True); run = right = seen = 0; torch.save(m.state_dict(), sys.argv[1])
    torch.save(m.state_dict(), sys.argv[1])
