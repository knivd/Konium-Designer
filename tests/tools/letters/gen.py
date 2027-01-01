"""Words as they stand on schematics, drawn and then spoilt the way scans and screenshots spoil them, for teaching the letter reader (train.py)."""
import glob, random, sys
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

CHARS = ''.join(chr(c) for c in range(32, 127)) + 'µΩ±°'
CAP = 56          # height of a capital in the first drawing
TALL, HIGH = 20, 32  # height of a capital, and of the strip, as the reader gets them

FILES = """dejavu/DejaVuSans dejavu/DejaVuSans-Bold dejavu/DejaVuSans-Oblique dejavu/DejaVuSans-ExtraLight dejavu/DejaVuSansCondensed dejavu/DejaVuSansMono dejavu/DejaVuSansMono-Bold dejavu/DejaVuSerif
liberation/LiberationSans-Regular*4 liberation/LiberationSans-Bold*2 liberation/LiberationSans-Italic*2 liberation/LiberationSansNarrow-Regular*2 liberation/LiberationMono-Regular*3 liberation/LiberationMono-Bold liberation/LiberationSerif-Regular*2 liberation/LiberationSerif-Italic liberation/LiberationSerif-Bold
freefont/FreeMono*4 freefont/FreeMonoBold*2 freefont/FreeMonoOblique freefont/FreeSans*2 freefont/FreeSerif google-fonts/ofl/roboto/Roboto* google-fonts/ofl/opensans/OpenSans* google-fonts/ofl/dmsans/* google-fonts/ofl/sourcesans3/* google-fonts/ofl/anonymouspro/*""".split()


def fonts():
    out = []
    for f in FILES:
        n = 1
        if f[-2:-1] == '*' and f[-1].isdigit(): f, n = f[:-2], int(f[-1])
        g = sorted(glob.glob(f'/usr/share/fonts/truetype/{f}.ttf')) if '*' not in f else sorted(glob.glob(f'/usr/share/fonts/truetype/{glob_safe(f)}'))[:3]
        out += [x for x in g if x.endswith('.ttf')] * n
    return out


def glob_safe(f): return f if f.endswith('*') else f + '*'


class Face:
    """One typeface: its letters as masks, all on one line of writing; `pen` draws them as lines of one thickness, as drawing programs do."""
    def __init__(self, path, pen=0):
        self.pen = pen
        f = ImageFont.truetype(path, 100); b = f.getbbox('H'); self.f = ImageFont.truetype(path, round(100 * CAP / (b[3] - b[1]))); self.base = self.f.getbbox('H')[3]; self.c = {}
        self.mono = abs(self.f.getlength('i') - self.f.getlength('W')) < 1

    def glyph(self, ch):
        g = self.c.get(ch)
        if g is None:
            w = self.f.getlength(ch); im = Image.new('L', (int(w) + 60, CAP * 2 + 20), 0); ImageDraw.Draw(im).text((30, 20 + CAP - self.base + 0), ch, 255, font=self.f); m = np.asarray(im)
            if self.pen and ch != ' ':
                from skimage.morphology import skeletonize
                m = skeletonize(cv2.GaussianBlur(m, (0, 0), 2) > 110).astype(np.uint8) * 255
            g = self.c[ch] = (m, w)
        return g

    def draw(self, text, space):
        gs = [self.glyph(c) for c in text]; W = int(sum(g[1] for g in gs) + space * len(gs)) + 80; out = np.zeros((CAP * 2 + 20, W), np.uint8); x = 10.0
        for m, w in gs:
            k = int(x); e = min(W, k + m.shape[1]); np.maximum(out[:, k:e], m[:, :e - k], out=out[:, k:e]); x += w + space
        return out


class Stroke:
    """The plotters' lettering that came with the first drawing programs."""
    def __init__(self, name):
        from HersheyFonts import HersheyFonts
        self.f = HersheyFonts(); self.f.load_default_font(name); self.f.normalize_rendering(100); l = [p for a, b in self.f.lines_for_text('H') for p in (a, b)]; h = max(p[1] for p in l) - min(p[1] for p in l); self.s = CAP / h; self.b = min(p[1] for p in l); self.pen = 1; self.mono = False; self.c = {}

    def glyph(self, ch):
        g = self.c.get(ch)
        if g is None:
            try: l = [(a, b) for a, b in self.f.lines_for_text(ch)]
            except Exception: l = []
            xs = [p[0] for a, b in l for p in (a, b)] or [0, 12]; x0, x1 = min(xs), max(xs); m = np.zeros((CAP * 2 + 20, int((x1 - x0) * self.s) + 62), np.uint8)
            for a, b in l: cv2.line(m, *[(int(30 + (p[0] - x0) * self.s), int(20 + CAP - (p[1] - self.b) * self.s)) for p in (a, b)], 255, 1)
            g = self.c[ch] = (m, (x1 - x0) * self.s + 0.32 * CAP if l else 0.6 * CAP)
        return g
    draw = Face.draw


class Plotter:
    """Lettering of straight lines on a grid with its corners cut off, as layout programs draw it; each one made is a little different."""
    def __init__(self):
        q = R.random; c = R.uniform(.5, 1.5); W = R.uniform(3.3, 4.4); H = 6.0; M = W / 2; h = R.choice([3.0, 3.0, 3.2, 3.6]); d = min(c, M); x = R.uniform(3.6, 4.4); e = min(d, x / 2); self.pen = 1; self.mono = q() < .4; self.c = {}
        pointed = q() < .7
        ring = lambda w, t, k, b=0: [(k, b), (w - k, b), (w, b + k), (w, t - k), (w - k, t), (k, t), (0, t - k), (0, b + k), (k, b)]
        g = {
            'A': [[(0, 0), (0, H - M * 1.1), (M, H), (W, H - M * 1.1), (W, 0)], [(0, h - .6), (W, h - .6)]] if q() < .7 else [[(0, 0), (M, H), (W, 0)], [(W * .2, 2.2), (W * .8, 2.2)]],
            'B': [[(0, 0), (0, H), (W - d, H), (W, H - d), (W, h + d * .8), (W - d * .8, h), (W, h - d * .8), (W, d), (W - d, 0), (0, 0)], [(0, h), (W - d * .8, h)]],
            'C': [[(W, H - d), (W - d, H), (d, H), (0, H - d), (0, d), (d, 0), (W - d, 0), (W, d)]] if q() < .6 else [[(W, H), (d, H), (0, H - d), (0, d), (d, 0), (W, 0)]],
            'D': [[(0, 0), (0, H), (W - d, H), (W, H - d), (W, d), (W - d, 0), (0, 0)]],
            'E': [[(W, H), (0, H), (0, 0), (W, 0)], [(0, h), (W * .75, h)]], 'F': [[(W, H), (0, H), (0, 0)], [(0, h), (W * .75, h)]],
            'G': [[(W, H), (d, H), (0, H - d), (0, d), (d, 0), (W - d, 0) if q() < .5 else (W, 0), (W, d) if q() < .5 else (W, 0), (W, h), (M, h)]],
            'H': [[(0, 0), (0, H)], [(W, 0), (W, H)], [(0, h), (W, h)]], 'I': [[(.8, 0), (2.4, 0)], [(.8, H), (2.4, H)], [(1.6, 0), (1.6, H)]] if q() < .7 else [[(0, 0), (0, H)]],
            'J': [[(W, H), (W, d), (W - d, 0), (d, 0), (0, d)]] if q() < .5 else [[(W * .3, H), (W, H)], [(W * .75, H), (W * .75, d), (W * .75 - d, 0), (0, 0)]],
            'K': [[(0, 0), (0, H)], [(W, H), (0, h - .5)], [(W * .3, h + .2), (W, 0)]], 'L': [[(0, H), (0, 0), (W, 0)]], 'M': [[(0, 0), (0, H), (M, h), (W, H), (W, 0)]], 'N': [[(0, 0), (0, H), (W, 0), (W, H)]],
            'O': [ring(W, H, d)], 'P': [[(0, 0), (0, H), (W - d, H), (W, H - d), (W, h - .5 + d), (W - d, h - .5), (0, h - .5)]], 'Q': [ring(W, H, d), [(W * .55, 1.8), (W, 0)]],
            'R': [[(0, 0), (0, H), (W - d, H), (W, H - d), (W, h - .5 + d), (W - d, h - .5), (0, h - .5)], [(W * .45, h - .5), (W, 0)]],
            'S': [[(W, H - d), (W - d, H), (d, H), (0, H - d), (0, h + d), (d, h), (W - d, h), (W, h - d), (W, d), (W - d, 0), (d, 0), (0, d)]], 'T': [[(0, H), (W, H)], [(M, H), (M, 0)]], 'U': [[(0, H), (0, d), (d, 0), (W - d, 0), (W, d), (W, H)]],
            'V': [[(0, H), (0, 2), (M, 0), (W, 2), (W, H)]] if pointed else [[(0, H), (M, 0), (W, H)]], 'W': [[(0, H), (0, 0), (M, h), (W, 0), (W, H)]] if q() < .5 else [[(0, H), (W * .25, 0), (M, h), (W * .75, 0), (W, H)]],
            'X': [[(0, 0), (W, H)], [(0, H), (W, 0)]] if q() < .6 else [[(0, 0), (0, 1), (W, 5), (W, 6)], [(0, 6), (0, 5), (W, 1), (W, 0)]], 'Y': [[(0, H), (0, H - 1), (M, h), (W, H - 1), (W, H)], [(M, h), (M, 0)]], 'Z': [[(0, H), (W, H), (0, 0), (W, 0)]],
            '0': [ring(W, H, d)] + ([[(d * .5, d * .5), (W - d * .5, H - d * .5)]] if q() < .55 else []), '1': [[(W * .2, H - 1.2), (M, H), (M, 0)], [(W * .2, 0), (W * .8, 0)]] if q() < .6 else [[(W * .2, H - 1.2), (M, H), (M, 0)]],
            '2': [[(0, H - d), (d, H), (W - d, H), (W, H - d), (W, h + .6), (0, .6), (0, 0), (W, 0)]], '3': [[(0, H), (W - d, H), (W, H - d), (W, h + d), (W - d, h), (W, h - d), (W, d), (W - d, 0), (0, 0)], [(W * .35, h), (W - d, h)]] if q() < .6 else [[(0, H - d), (d, H), (W - d, H), (W, H - d), (W, h + d * .7), (W - d * .7, h), (W, h - d * .7), (W, d), (W - d, 0), (d, 0), (0, d)], [(W * .35, h), (W - d * .7, h)]],
            '4': [[(W * .7, 0), (W * .7, H), (0, 2), (W, 2)]] if q() < .6 else [[(0, H), (0, h - .5), (W, h - .5)], [(W * .8, H), (W * .8, 0)]], '5': [[(W, H), (0, H), (0, h + .6), (W - d, h + .6), (W, h + .6 - d), (W, d), (W - d, 0), (d, 0), (0, d)]], '6': [[(W, H) if q() < .5 else (W * .8, H), (d * 1.4, H), (0, H - d * 1.4), (0, d), (d, 0), (W - d, 0), (W, d), (W, h - d), (W - d, h), (0, h)]],
            '7': [[(0, H), (W, H), (W, H - 1), (W * .25, 1), (W * .25, 0)]] if q() < .6 else [[(0, H), (W, H), (W * .3, 0)]], '8': [ring(W, h, min(d, h / 2 - .2)), ring(W, H, min(d, (H - h) / 2 - .2), h)], '9': [[(W * .2, 0), (W - d * 1.4, 0), (W, d * 1.4), (W, H - d), (W - d, H), (d, H), (0, H - d), (0, h + d), (d, h), (W, h)]],
            'a': [[(d, x), (W - d, x), (W, x - d), (W, 0), (d, 0), (0, e), (0, x * .45), (d * .6, x * .6), (W, x * .6)]], 'b': [[(0, H), (0, 0), (W - e, 0), (W, e), (W, x - e), (W - e, x), (0, x)]], 'c': [[(W, x), (e, x), (0, x - e), (0, e), (e, 0), (W, 0)]], 'd': [[(W, H), (W, 0), (e, 0), (0, e), (0, x - e), (e, x), (W, x)]],
            'e': [[(W, 0), (e, 0), (0, e), (0, x - e), (e, x), (W - e, x), (W, x - e), (W, x * .5), (0, x * .5)]], 'f': [[(W * .8, H), (W * .6, H), (W * .4, H - .8), (W * .4, 0)], [(0, h), (W * .8, h)]], 'g': [[(W, x), (e, x), (0, x - e), (0, e), (e, 0), (W, 0)], [(W, x), (W, -1.2), (W - .8, -2), (M * .6, -2)]], 'h': [[(0, H), (0, 0)], [(0, x), (W - e, x), (W, x - e), (W, 0)]],
            'i': [[(.4, x), (1.2, x), (1.2, 0)], [(1.2, x + 1.2), (1.2, x + 1.6)], [(.4, 0), (2, 0)]], 'j': [[(1.2, x), (1.2, -1.2), (.4, -2)], [(1.2, x + 1.2), (1.2, x + 1.6)]], 'k': [[(0, H), (0, 0)], [(W * .8, x), (0, x * .4)], [(W * .25, x * .55), (W * .8, 0)]], 'l': [[(.4, H), (1.2, H), (1.2, 0)], [(.4, 0), (2, 0)]], 'm': [[(0, 0), (0, x), (W - .8, x), (W, x - .8), (W, 0)], [(M, x), (M, 0)]], 'n': [[(0, 0), (0, x), (W - e, x), (W, x - e), (W, 0)]], 'o': [ring(W, x, e)],
            'p': [[(0, -2), (0, x), (W - e, x), (W, x - e), (W, e), (W - e, 0), (0, 0)]], 'q': [[(W, -2), (W, x), (e, x), (0, x - e), (0, e), (e, 0), (W, 0)]], 'r': [[(0, 0), (0, x)], [(0, x - 1.4), (1.4, x), (W * .7, x)]], 's': [[(W, x), (.7, x), (0, x - .7), (.7, x * .5), (W - .7, x * .5), (W, .7), (W - .7, 0), (0, 0)]], 't': [[(W * .4, H - .6), (W * .4, .8), (W * .6, 0), (W * .8, 0)], [(0, x), (W * .8, x)]], 'u': [[(0, x), (0, e), (e, 0), (W, 0), (W, x)]],
            'v': [[(0, x), (0, 1.6), (M, 0), (W, 1.6), (W, x)]] if pointed else [[(0, x), (M, 0), (W, x)]], 'w': [[(0, x), (0, .8), (M * .5, 0), (M, 1.2), (M * 1.5, 0), (W, .8), (W, x)]], 'x': [[(0, 0), (W, x)], [(0, x), (W, 0)]], 'y': [[(0, x), (0, e), (e, 0), (W, 0)], [(W, x), (W, -1.2), (W - .8, -2), (M * .6, -2)]], 'z': [[(0, x), (W, x), (0, 0), (W, 0)]],
            '.': [ring(.5, .5, .1)], ',': [[(.4, .5), (.4, 0), (0, -1)]], ':': [ring(.5, .5, .1), ring(.5, x, .1, x - .5)], ';': [[(.4, .5), (.4, 0), (0, -1)], ring(.5, x, .1, x - .5)], '-': [[(0, h), (W, h)]], '_': [[(0, -.9), (W, -.9)]], '+': [[(0, h), (W, h)], [(M, h - M), (M, h + M)]], '/': [[(0, 0), (W, H)]] if q() < .5 else [[(0, 0), (0, .6), (W, H - .6), (W, H)]], '=': [[(0, h + .9), (W, h + .9)], [(0, h - .9), (W, h - .9)]],
            '(': [[(1.6, H + .6), (0, H - 1), (0, 1), (1.6, -.6)]], ')': [[(0, H + .6), (1.6, H - 1), (1.6, 1), (0, -.6)]], '[': [[(1.4, H), (0, H), (0, 0), (1.4, 0)]], ']': [[(0, H), (1.4, H), (1.4, 0), (0, 0)]], '%': [[(0, 0), (W, H)], ring(1.4, H, .3, H - 1.4), [(W - 1.4, 0), (W, 0), (W, 1.4), (W - 1.4, 1.4), (W - 1.4, 0)]], '#': [[(W * .3, 0), (W * .3, H)], [(W * .7, 0), (W * .7, H)], [(0, 2), (W, 2)], [(0, 4), (W, 4)]], '*': [[(0, h), (W, h)], [(W * .2, h - 1.6), (W * .8, h + 1.6)], [(W * .2, h + 1.6), (W * .8, h - 1.6)]], "'": [[(0, H), (0, H - 1.4)]], '"': [[(0, H), (0, H - 1.4)], [(1.2, H), (1.2, H - 1.4)]], '|': [[(0, -1), (0, H + 1)]], '<': [[(W, H - 1), (0, h), (W, 1)]], '>': [[(0, H - 1), (W, h), (0, 1)]], '!': [[(0, H), (0, 2)], ring(.4, .4, .1)], '~': [[(0, h), (W * .25, h + .8), (W * .75, h - .8), (W, h)]],
        }
        self.g = g; self.W = W; self.room = R.uniform(1.1, 2.0)

    def glyph(self, ch):
        g = self.c.get(ch)
        if g is None:
            k = CAP / 6; l = self.g.get(ch, []); xs = [p[0] for q in l for p in q] or [0]; wide = max(self.W, max(xs)) if self.mono else max(xs); off = (wide - max(xs)) / 2 if self.mono else 0; m = np.zeros((CAP * 2 + 20, int(wide * k) + 62), np.uint8)
            for q in l:
                for a, b in zip(q, q[1:]): cv2.line(m, (int(30 + (a[0] + off) * k), int(20 + CAP - a[1] * k)), (int(30 + (b[0] + off) * k), int(20 + CAP - b[1] * k)), 255, 1)
            g = self.c[ch] = (m, (wide + self.room) * k if l else 4 * k)
        return g
    draw = Face.draw


UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
R = random.Random()
DES = 'R R R R C C C C C L D Q U U IC J P X Y F K T M S H FB TP SW CN LED JP RN CR DS BT FL RV VR TR ZD RP CP TVS'.split()
PIN = 'VCC VDD GND VSS VIN VOUT EN RST RESET NRST SDA SCL MOSI MISO SCK CS SS TX RX TXD RXD CLK DIN DOUT INT IRQ WR RD OE CE WP HOLD BOOT0 XTAL1 XTAL2 OSC_IN OSC_OUT AGND DGND PGND VREF AREF ADC DAC PWM SW FB COMP BST NC USB_DP USB_DM D+ D- CC1 CC2 VBUS SWDIO SWCLK TDI TDO TMS TCK TRST ON OFF RTS CTS DTR DSR DCD RI AIN COM NO OUT IN A B C E G K RE DE DI RO Y Z'.split()
NET = PIN + '3V3 5V 12V 1V8 24V 0V +3V3 +5V +12V -12V +3.3V V+ V- VBAT VSYS P1V8 P5V0 DVDD AVDD IOVDD BUS DATA SYNC CLOCK RADIO LED BTN KEY UART SPI I2C CAN CANH CANL ETH SENSE MOTOR PUMP VALVE ALARM READY BUSY FAULT STATUS ENABLE SELECT LATCH RESET TEMP LIGHT AUDIO MIC SPK CHARGE LOAD GATE DRIVE'.split()
WORDS = 'the of and to for with not fitted fit place close as possible pin decoupling input output power supply regulator connector header programming debug button switch sensor motor drive isolated non-isolated ground shield note see page sheet total current max min typ from battery charger filter crystal optional test point analog digital Screw Terminal Header Green Red Blue Jumper Mounting Hole USB Type Rev Date Drawn Checked Title Size Number Document File'.split()


def num(n): return ''.join(R.choice('0123456789') for _ in range(n))


def value():
    k = R.random(); v = R.choice(['1', '2.2', '3.3', '4.7', '10', '22', '33', '47', '100', '220', '470', '680', '1.5', '0.1', '5.1', '4.99', '49.9', '12.1', '1.58', '22.1', num(1), num(2), num(3), num(1) + '.' + num(1), num(1) + '.' + num(2)])
    if k < .3: return v + R.choice(['k', 'K', 'R', 'M', 'r', 'kr', 'kΩ', 'Ω', ' ohm', 'k 1%', '', 'K/0402'])
    if k < .65: return v + R.choice(['u', 'n', 'p', 'uF', 'nF', 'pF', 'µF', 'uF/16V', 'nF 50V', 'UF', 'PF'])
    if k < .75: return v + R.choice(['uH', 'mH', 'nH', 'uH/2A'])
    if k < .85: return v + R.choice(['V', 'mW', 'W', 'mA', 'A', 'MHz', 'kHz', '%', 'Hz', '°C'])
    if k < .93: return num(1) + R.choice('kKRMrunp') + num(R.choice([1, 2]))
    return R.choice(['0402', '0603', '0805', '1206', 'R0402', 'C0603', 'SOT-23', 'SOT23-5', 'SOIC-8', 'QFN-32', 'DNF', 'DNP', 'NC', 'TSSOP-20', 'LQFP48'])


def part():
    a = ''.join(R.choice(UP) for _ in range(R.randint(1, 4))); b = num(R.randint(1, 5)); c = ''.join(R.choice(UP + '0123456789') for _ in range(R.randint(0, 6))); return a + b + c + (R.choice('-/') + ''.join(R.choice(UP + '0123456789') for _ in range(R.randint(1, 4))) if R.random() < .4 else '')


def net():
    l = [R.choice(NET) if R.random() < .75 else ''.join(R.choice(UP) for _ in range(R.randint(1, 5))) for _ in range(R.choice([1, 2, 2, 3]))]
    if R.random() < .4: l.append(num(R.choice([1, 1, 2])))
    t = R.choice(['_', '_', '_', '-', '.', '/', '']).join(l); return R.choice(['', '', '', '/', '~', '!', '#', 'n']) + t + (R.choice(['_N', '#', '+', '-', '*', 'n', '[' + num(1) + ']', '(' + num(1) + ')']) if R.random() < .15 else '')


def word():
    k = R.random()
    if k < .16: return num(R.choice([1, 1, 1, 2, 2, 2, 3]))
    if k < .22: return R.choice(UP) + num(R.choice([1, 1, 2]))
    if k < .40: return R.choice(DES) + num(R.choice([1, 1, 2, 2, 3, 3, 4])) + (R.choice('ABCD') if R.random() < .08 else '')
    if k < .54: return value()
    if k < .64: return R.choice(PIN) + (num(1) if R.random() < .3 else '')
    if k < .77: return net()
    if k < .87: return part()
    if k < .94: return ' '.join(R.choice(WORDS) if R.random() < .8 else word() for _ in range(R.randint(1, 4)))[:26]
    return ''.join(R.choice(CHARS[1:]) for _ in range(R.randint(1, 8)))


class Maker:
    def __init__(self, seed):
        R.seed(seed); self.r = np.random.default_rng(seed); self.faces = []; paths = fonts(); seen = {}
        for p in paths: self.faces.append(seen.setdefault(p, None) or seen.__setitem__(p, Face(p)) or seen[p])
        pens = [p for p in dict.fromkeys(paths) if any(s in p for s in ('FreeMono.ttf', 'LiberationMono-Regular', 'DejaVuSansMono.ttf', 'LiberationSans-Regular', 'DejaVuSans.ttf', 'FreeSans.ttf', 'LiberationSansNarrow-Regular', 'AnonymousPro-Regular', 'FreeSerif.ttf'))]
        self.pens = [Face(p, 1) for p in pens]; self.strokes = []
        for n in ('futural', 'rowmans', 'rowmans', 'futural', 'futuram', 'timesr'):
            try: s = Stroke(n); self.strokes.append(s)
            except Exception: pass
        self.plots = [Plotter() for _ in range(40)]

    def one(self):
        r = self.r; k = r.random(); face = R.choice(self.faces) if k < .44 else R.choice(self.pens) if k < .72 else R.choice(self.plots) if k < .88 or not self.strokes else R.choice(self.strokes)
        text = word().strip() or 'R1'
        if isinstance(face, Stroke) or face.pen: text = ''.join(c for c in text if c in CHARS[:95] or not isinstance(face, Stroke)) or 'C7'
        if isinstance(face, Plotter): text = ''.join(c for c in text if c == ' ' or c in face.g).strip() or 'V5'
        text = text[:30]; m = face.draw(text, 0 if r.random() < .6 else r.uniform(-.02, .3) * CAP)
        if face.pen:
            t = r.uniform(3, 12); m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(t), int(t))))
        elif r.random() < .2: m = cv2.dilate(m, np.ones((R.choice([2, 3, 4]),) * 2, np.uint8))
        elif r.random() < .1: m = cv2.erode(m, np.ones((2, 2), np.uint8))
        if r.random() < .3: sx = r.uniform(.72, 1.15); m = cv2.resize(m, None, fx=sx, fy=1, interpolation=cv2.INTER_AREA)
        if r.random() < .25: a, sh = r.normal(0, .8) * np.pi / 180, r.uniform(-.06, .2) if r.random() < .3 else 0; m = cv2.warpAffine(m, np.float32([[1, a + sh, -sh * CAP], [-a, 1, a * m.shape[1] / 2]]), (m.shape[1] + 20, m.shape[0]))
        ys, xs = np.where(m > 60)
        if not len(ys): return self.one()
        y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
        # The strip: the word in its middle, as the reader cuts it out, with things of the drawing at its edge now and then
        pad = int(HIGH / TALL * CAP / 2 + 30); cy = (y0 + y1) // 2; big = np.zeros((2 * pad, x1 - x0 + 80), np.uint8); a0, a1 = max(0, cy - pad), min(m.shape[0], cy + pad); big[a0 - cy + pad:a1 - cy + pad, 40:40 + x1 - x0 + 1] = m[a0:a1, x0:x1 + 1]
        if r.random() < .16:
            t = int(r.uniform(3, 9)); y = pad + int((y1 - y0) / 2 + r.uniform(.06, .4) * CAP) if r.random() < .75 else pad - int((y1 - y0) / 2 + r.uniform(.15, .45) * CAP); q = r.random(); cv2.line(big, (0 if q < .7 else int(r.uniform(0, big.shape[1] / 2)), y), (big.shape[1], y), int(r.uniform(120, 255)), t)
        # As small as it was scanned, blurred, squeezed, and made large again
        small = min(26., float(np.exp(r.uniform(np.log(7.5), np.log(24))))); f = small / CAP; ox, oy = r.random() / f * .9, r.random() / f * .9; M = np.float32([[1, 0, ox], [0, 1, oy]]); big = cv2.warpAffine(big, M, (big.shape[1] + int(1 / f), big.shape[0]))
        if r.random() < .6: big = cv2.GaussianBlur(big, (0, 0), r.uniform(.15, .75) / f)
        s = cv2.resize(big, None, fx=f, fy=f, interpolation=cv2.INTER_AREA if r.random() < .8 else cv2.INTER_LINEAR).astype(np.float32) / 255
        dark = r.uniform(.45, 1); paper = r.uniform(.88, 1); g = paper - s * dark * paper
        if r.random() < .5: g += r.normal(0, r.uniform(.005, .06), g.shape)
        g = np.clip(g * 255, 0, 255).astype(np.uint8)
        if r.random() < .6:
            ph, pw = R.randint(0, 7), R.randint(0, 7); g2 = np.full((g.shape[0] + ph + 8, g.shape[1] + pw + 8), int(paper * 255), np.uint8); g2[ph:ph + g.shape[0], pw:pw + g.shape[1]] = g; g = cv2.imdecode(cv2.imencode('.jpg', g2, [cv2.IMWRITE_JPEG_QUALITY, R.randint(18, 90)])[1], 0)[ph:ph + g.shape[0], pw:pw + g.shape[1]]
        z = TALL / small * r.uniform(.86, 1.14); g = cv2.resize(g, None, fx=z, fy=z, interpolation=R.choice([cv2.INTER_CUBIC, cv2.INTER_CUBIC, cv2.INTER_LINEAR]))
        c = g.shape[0] / 2 + r.normal(0, 1.1); y = int(round(c - HIGH / 2)); strip = np.full((HIGH, g.shape[1]), int(paper * 255), np.uint8); s0, s1 = max(0, y), min(g.shape[0], y + HIGH); strip[s0 - y:s1 - y] = g[s0:s1]
        cut = int(max(0, 40 / CAP * TALL - r.uniform(3, 9))); strip = strip[:, cut:max(cut + 12, strip.shape[1] - cut)]
        # (black is 1, paper 0, the word's own darkest and lightest taken as those)
        x = strip.astype(np.float32); hi, lo = np.percentile(x, 85), np.percentile(x, 1.5); x = np.clip((hi - x) / max(18, hi - lo), 0, 1.2); return x, text


if __name__ == '__main__':
    m = Maker(int(sys.argv[2]) if len(sys.argv) > 2 else 1); rows = []; im = np.full((40 * 24, 1500), 255, np.uint8); x = y = 0; texts = []
    for _ in range(200):
        a, t = m.one()
        if x + a.shape[1] > 1490: x = 0; y += 40; texts.append('\n')
        if y + 40 > im.shape[0]: break
        im[y:y + HIGH, x:x + a.shape[1]] = 255 - np.clip(a * 255, 0, 255); texts.append(t); x += a.shape[1] + 14
    cv2.imwrite(sys.argv[1], im); print(' | '.join(texts))
