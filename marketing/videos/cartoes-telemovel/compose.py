"""The ad: a 3D phone that never stops moving, and cards that leave its screen.

  python3 compose.py                          the video, to ../finais/
  VIDEO=cafe python3 compose.py               another of the scripts in anuncios.py
  PREVIEW=sheet python3 compose.py            16 stills on one contact sheet
  THEME=mono python3 compose.py               black and white, with green and red
  PREVIEW=1.2,5.4 OUT=/tmp/f python3 compose.py   stills at those seconds, one PNG each

Reads ecras/ or ecras-anuncios/ (made by capture.cjs). Needs Pillow, numpy, ffmpeg and the Inter
fonts (FONT_DIR). Every frame depends only on its time, so they are drawn in
parallel and piped to ffmpeg in order.
"""
import json
import math
import os
import subprocess
import sys
import tempfile
import wave
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

import penny
from anuncios import VIDEOS

HERE = os.path.dirname(os.path.abspath(__file__))
FINAL = os.path.join(HERE, '..', 'finais')
THEME = os.environ.get('THEME', 'gold')
MONO = THEME == 'mono'
VIDEO = VIDEOS[os.environ.get('VIDEO', 'cartoes')]
SCREENS = os.path.join(HERE, VIDEO['screens'] + ('-mono' if MONO else ''))
NAME = VIDEO['name'] + '-' + ('preto-branco-' if MONO else '') + 'en-9x16'
FONT_DIR = os.environ.get('FONT_DIR', '/usr/share/fonts/opentype/inter/')
W, H, FPS = 1080, 1920, 60


def tone(*rgb):
    """A colour of the gold version, or the grey as bright as it in the black and white one."""
    if not MONO:
        return rgb
    grey = round(0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2])
    return (grey, grey, grey)


GOLD, IVORY = tone(201, 168, 106), (245, 245, 245) if MONO else (242, 234, 217)
INK = (0, 0, 0) if MONO else (20, 18, 16)
# The word that matters. In gold, the app's gold a little brighter, as it is read over black. In black
# and white, the app's own green and red: red for money that leaves, green for the rest.
KEY = {'plus': (52, 211, 153), 'minus': (248, 113, 113)} if MONO else {'plus': (222, 188, 122), 'minus': (222, 188, 122)}

# ---------- the script ----------
# A fast video cuts on a beat: everything takes under half the time, and cards leave sideways instead of going home.
FAST = VIDEO.get('fast', False)
PACE = 0.45 if FAST else 1.0
FIRST = VIDEO.get('first', 2.6)      # when the hook ends and the first feature starts
HOOK = VIDEO['hook'] and dict(t0=-0.4 if FAST else 0.25, t1=FIRST - 0.15 * PACE if FAST else 2.45, **VIDEO['hook'])
FEATURES = VIDEO['features']
LENGTH = [f.get('d', 4.3) for f in FEATURES]
START = [FIRST + sum(LENGTH[:i]) for i in range(len(FEATURES))]
SLOGAN = 'Your money. One place.'
NOTE = 'Screens show sample data'
END0 = START[-1] + LENGTH[-1]        # the phone leaves and the logo arrives
TOTAL = END0 + VIDEO.get('tail', 2.9 if FAST else 3.9)
# Inside a feature, in seconds from its start.
OUT0 = [f.get('out', 0.1 if FAST else 0.55) for f in FEATURES]
OUT_D, BACK_D, STAGGER = (0.42, 0.2, 0.07) if FAST else (0.85, 0.65, 0.13)
BACK0 = [d - 1.15 for d in LENGTH]    # when the cards go home
SWAP0, SWAP_D = (-0.17, 0.34) if FAST else (-0.4, 0.75)           # the light that crosses the glass and changes the screen


def feature_at(t):
    return max([i for i, s in enumerate(START) if t >= s], default=0)


def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def smooth(x):
    """Starts and stops with no speed and no jolt."""
    x = clamp(x)
    return x * x * x * (x * (6 * x - 15) + 10)


def ease_out(x):
    return 1 - (1 - clamp(x)) ** 3


def font(name, size):
    return ImageFont.truetype(os.path.join(FONT_DIR, name), round(size))


def round_mask(w, h, r):
    m = Image.new('L', (w * 2, h * 2), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w * 2 - 1, h * 2 - 1), r * 2, fill=255)
    return m.resize((w, h), Image.LANCZOS)


def scaled(mask, a):
    return mask if a >= 0.998 else mask.point([round(v * a) for v in range(256)])


# ---------- the screens ----------
K = 3                                # picture px per CSS px
SW, SH, BAR = 390, 844, 46           # the glass, and the status bar drawn over the capture
META = json.load(open(os.path.join(SCREENS, 'ecras.json')))
PAGES = {n: Image.open(os.path.join(SCREENS, m['file'])).convert('RGB') for n, m in META.items()}


def soften(page, box):
    """A white card turned to silver, lighter at its top left: pure white glares in a video this dark."""
    x, y, w, h = (round(v * K) for v in box)
    across, down = np.arange(w)[None, :] / w, np.arange(h)[:, None] / h
    silver = (0.76 - 0.2 * (across * 0.55 + down * 0.45)) * 255
    shade = Image.fromarray(silver.astype(np.uint8), 'L').convert('RGB')
    page.paste(ImageChops.multiply(page.crop((x, y, x + w, y + h)), shade), (x, y))


if MONO:
    _b = META['home']['boxes']['networth']
    for _n in ('home', 'home-after', 'home-private'):
        if _n in PAGES:
            soften(PAGES[_n], (_b['x'], _b['y'], _b['w'], _b['h']))
    _b = META['goals']['boxes'].get('newgoal', dict(x=16, y=190, w=358, h=88))
    soften(PAGES['goals'], (_b['x'], _b['y'], _b['w'], _b['h']))       # "New goal", the other white card
NAVS = {n: Image.open(os.path.join(SCREENS, m['nav'])).convert('RGBA') for n, m in META.items() if m['nav']}


def make_chrome():
    """What the phone draws over any app: time, signal, battery, island, home indicator."""
    im = Image.new('RGBA', (SW * K, SH * K), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    ink, cy = (245, 243, 238, 255), 27 * K
    d.text((54 * K, cy), '9:41', font=font('Inter-SemiBold.otf', 16.5 * K), fill=ink, anchor='mm')
    x = (SW - 30) * K
    d.rounded_rectangle((x - 25 * K, cy - 6 * K, x, cy + 6 * K), 3.8 * K, outline=(245, 243, 238, 150), width=K)
    d.rounded_rectangle((x - 23 * K, cy - 4 * K, x - 2 * K, cy + 4 * K), 2.2 * K, fill=ink)
    d.rounded_rectangle((x + 1.3 * K, cy - 2 * K, x + 2.8 * K, cy + 2 * K), K, fill=(245, 243, 238, 150))
    wx, wy = x - 40 * K, cy + 5 * K
    for r in (11.5, 7.5):
        d.arc((wx - r * K, wy - r * K, wx + r * K, wy + r * K), 225, 315, fill=ink, width=round(2.3 * K))
    d.pieslice((wx - 4 * K, wy - 4 * K, wx + 4 * K, wy + 4 * K), 225, 315, fill=ink)
    for j in range(4):
        bx = x - 72 * K + j * 5 * K
        d.rounded_rectangle((bx, cy + 5 * K - (4 + 2.4 * j) * K, bx + 3.2 * K, cy + 5 * K), K, fill=ink)
    d.rounded_rectangle(((SW / 2 - 60) * K, 10 * K, (SW / 2 + 60) * K, 45 * K), 17.5 * K, fill=(0, 0, 0, 255))
    d.rounded_rectangle(((SW / 2 - 67) * K, (SH - 10) * K, (SW / 2 + 67) * K, (SH - 5) * K), 2.5 * K, fill=(235, 232, 226, 255))
    return im


CHROME = make_chrome()


def make_band(width, slope, strength):
    """A soft diagonal light, three screens wide so it can start and end off the glass."""
    w, h = SW * K // 4, SH * K // 4
    xx = np.arange(w * 3)[None, :] - w * 1.5 + (np.arange(h)[:, None] - h / 2) * slope
    g = np.exp(-(xx / (w * width)) ** 2) * strength
    tint = np.array(tone(255, 240, 212)) / 255
    return Image.fromarray((g[..., None] * tint).clip(0, 255).astype(np.uint8), 'RGB').resize((SW * K * 3, SH * K), Image.BILINEAR)


SWAP_LIGHT = make_band(0.2, 0.42, 150)
GLARE = make_band(0.3, 0.42, 20)
_w = SW * K
_ramp = (np.arange(_w * 3)[None, :] - _w * 1.5 + (np.arange(SH * K)[:, None] - SH * K / 2) * 0.42) / (_w * 0.1)
WIPE = Image.fromarray(((1 - np.clip(_ramp, -1, 1)) * 127.5).astype(np.uint8), 'L')     # white where the light has passed
del _ramp


def slide(strip, u):
    """The screen-sized piece of a three-screen strip whose middle is at u (0 off the left, 1 off the right)."""
    x = round(_w * (2.15 - 2.3 * u))
    return strip.crop((x, 0, x + _w, SH * K))


def scroll_at(i, t):
    """How far feature i's page has slid. The second one slides from where the first was."""
    f, start = FEATURES[i], START[i]
    if i > 0 and FEATURES[i - 1]['screen'] == f['screen']:
        before = FEATURES[i - 1]['scroll']
        return before + (f['scroll'] - before) * smooth((t - start + 0.5 * PACE) / PACE)
    return f['scroll'] * smooth((t - start + 0.3 * PACE) / PACE) if f['scroll'] else 0.0


def card_progress(i, n, t):
    """0 on the screen, 1 in front of the camera."""
    u = t - START[i] - STAGGER * n
    if FAST:
        return ease_out((u - OUT0[i]) / OUT_D)
    return smooth((u - OUT0[i]) / OUT_D) * (1 - smooth((u - BACK0[i]) / BACK_D))


def card_exit(i, t):
    """In a fast video, 0 to 1 as the cards are swept off before the cut."""
    return clamp((t - START[i] - LENGTH[i] + BACK_D) / BACK_D) ** 2 if FAST else 0.0


def page(i, t):
    f = FEATURES[i]
    top = round(scroll_at(i, t) * K)
    out = Image.new('RGB', (_w, SH * K), INK)
    out.paste(PAGES[f['screen']].crop((0, top, _w, top + (SH - BAR) * K)), (0, BAR * K))
    for n, (key, _, _) in enumerate(f['cards']):
        e = card_progress(i, n, t)
        if e > 0:                    # the place the card left
            b = META[f['screen']]['boxes'][key]
            size = (round(b['w'] * K), round(b['h'] * K))
            hole = Image.new('RGB', size, tone(13, 12, 10))
            ImageDraw.Draw(hole).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), b['r'] * K, outline=tone(46, 39, 27), width=4)
            out.paste(hole, (round(b['x'] * K), round((b['y'] + BAR) * K) - top), scaled(round_mask(*size, round(b['r'] * K)), clamp(e * 30) * (1 - card_exit(i, t))))
    nav = NAVS[f['screen']]
    out.paste(nav, (0, BAR * K), nav)
    if 'entry-0' in [name for _, name in f.get('steps', [])]:
        fill_form(out, f, t - START[i])
    elif f.get('steps'):
        out = change(out, f, t - START[i])
    touch(out, f, t - START[i])
    return out


def change(out, f, u):
    """The same page seen another way, one after the other: another theme, or the amounts hidden."""
    for at, name in f['steps']:
        if u >= at:
            new = Image.new('RGB', out.size, PAGES[name].getpixel((4, 4)))
            top = round(f['scroll'] * K)
            new.paste(PAGES[name].crop((0, top, _w, top + (SH - BAR) * K)), (0, BAR * K))
            new.paste(NAVS[name], (0, BAR * K), NAVS[name])
            out = Image.blend(out, new, clamp((u - at) / 0.1))
    return out


def fill_form(out, f, u):
    """Quick entry: the form slides up over the page, then each step replaces the last."""
    done = [(at, name) for at, name in f['steps'] if u >= at]
    if done:
        at, name = done[-1]
        top = round(META[f['steps'][0][1]]['boxes']['sheet']['y'] * K)
        if len(done) == 1:
            e = ease_out((u - at) / (0.24 if FAST else 0.42))
            sheet = PAGES[name].crop((0, top, _w, PAGES[name].height))
            shade = scaled_rgb(out.crop((0, BAR * K, _w, SH * K)), 1 - 0.65 * e)
            shade.paste(sheet, (0, top + round((1 - e) * sheet.height)), rounded_top(sheet.size))
            out.paste(shade, (0, BAR * K))
        else:
            e = clamp((u - at) / ((0.12 if FAST else 0.3) if name == f['steps'][-1][1] else 0.02))
            out.paste(Image.blend(PAGES[done[-2][1]], PAGES[name], e), (0, BAR * K))


def touch(out, f, u):
    for at, name, key in f.get('taps', []):
        v = (u - at + (0.15 if FAST else 0.22)) / (0.4 if FAST else 0.6)        # arrives, presses, lets go
        if 0 < v < 1:
            b = META[name]['boxes'][key]
            x, y = (b['x'] + b['w'] / 2) * K, (b['y'] + b['h'] / 2 + BAR) * K
            press = math.sin(math.pi * v)
            # A dark halo first, so the finger also shows on a white button.
            for r, a, ink in ((31 - 4 * press, 120 * press, (0, 0, 0)), (20 + 34 * v, 110 * (1 - v) * clamp(v * 3 - 0.8), tone(255, 246, 228)),
                              (23 - 5 * press, 215 * press, tone(214, 206, 190))):
                r = round(r * K)
                m = Image.new('L', (r * 2, r * 2), 0)
                ImageDraw.Draw(m).ellipse((0, 0, r * 2 - 1, r * 2 - 1), fill=round(a))
                out.paste(ink, (round(x - r), round(y - r)), m)


def rounded_top(size):
    m = Image.new('L', size, 255)
    m.paste(round_mask(size[0], 60 * K, 22 * K).crop((0, 0, size[0], 30 * K)), (0, 0))
    return m


def glass(t):
    im = page(feature_at(t), t)
    for j in range(1, len(FEATURES)):
        u = (t - START[j] - SWAP0) / SWAP_D
        if 0 < u < 1 and FEATURES[j]['screen'] != FEATURES[j - 1]['screen']:
            e = u * u * (3 - 2 * u)
            im = Image.composite(page(j, t), page(j - 1, t), slide(WIPE, e))
            im = ImageChops.add(im, slide(SWAP_LIGHT, e))
    im.paste(CHROME, (0, 0), CHROME)
    return im


# ---------- the phone ----------
BEZEL, RIM, BUTTON = 12, 5, 3
EDGE = BEZEL + RIM
R_SCREEN, R_BODY = 50, 50 + EDGE
BW, BH = (SW + 2 * EDGE + 2 * BUTTON) * K, (SH + 2 * EDGE) * K
GX, GY = (BUTTON + EDGE) * K, EDGE * K           # where the glass starts in the flat body


def make_body():
    im = Image.new('RGBA', (BW, BH), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    x0, x1 = BUTTON * K, BW - BUTTON * K
    for y0, y1, left in ((150, 180, True), (212, 270, True), (284, 342, True), (232, 326, False)):
        x = 0 if left else x1 - 2 * K
        d.rounded_rectangle((x, (EDGE + y0) * K, x + (BUTTON + 2) * K, (EDGE + y1) * K), 2 * K, fill=tone(112, 104, 92) + (255,))
    yy, xx = np.mgrid[0:BH // 4, 0:(x1 - x0) // 4].astype(np.float32)
    nx, ny = xx / xx.max() * 2 - 1, yy / yy.max() * 2 - 1
    v = 118 + 58 * (-0.5 * nx - 0.7 * ny) + 26 * np.sin(nx * 7 + ny * 5)
    metal = np.stack([v, v, v] if MONO else [v, v * 0.95, v * 0.86], -1).clip(20, 250).astype(np.uint8)
    shape = round_mask(x1 - x0, BH, R_BODY * K)
    im.paste(Image.fromarray(metal, 'RGB').resize((x1 - x0, BH), Image.BICUBIC), (x0, 0), shape)
    d.rounded_rectangle((x0 + K, K, x1 - K, BH - K), (R_BODY - 1) * K, outline=tone(236, 224, 200) + (255,), width=2)
    d.rounded_rectangle((x0 + RIM * K, RIM * K, x1 - RIM * K, BH - RIM * K), (R_BODY - RIM) * K, fill=(3, 3, 3, 255))
    side = Image.new('L', (BW, BH), 0)
    side.paste(shape, (x0, 0))
    return im, side


BODY, SIDE = make_body()
GLASS_MASK = round_mask(_w, SH * K, R_SCREEN * K)
FOCAL, DEPTH = 1700.0, 30.0


def rotation(yaw, pitch, roll):
    y, p, r = (math.radians(a) for a in (yaw, pitch, roll))
    ry = np.array([[math.cos(y), 0, math.sin(y)], [0, 1, 0], [-math.sin(y), 0, math.cos(y)]])
    rx = np.array([[1, 0, 0], [0, math.cos(p), -math.sin(p)], [0, math.sin(p), math.cos(p)]])
    rz = np.array([[math.cos(r), -math.sin(r), 0], [math.sin(r), math.cos(r), 0], [0, 0, 1]])
    return rz @ rx @ ry


def project(points, rot, scale, cx, cy):
    q = points @ rot.T
    f = FOCAL / (FOCAL + q[:, 2])
    return np.stack([cx + scale * q[:, 0] * f, cy + scale * q[:, 1] * f], -1)


def warp(src, quad, box, resample, inset=0):
    """`src` seen as `quad` (its corners on the frame, clockwise from top left), cut to `box`.

    `inset` is an empty margin around the picture: with nothing beyond its edge to
    blend with, a straight side comes out as steps.
    """
    w, h = src.size[0] - inset, src.size[1] - inset
    a, b = [], []
    for (X, Y), (x, y) in zip(quad - np.array(box[:2]), ((inset, inset), (w, inset), (w, h), (inset, h))):
        a.append([X, Y, 1, 0, 0, 0, -X * x, -Y * x])
        a.append([0, 0, 0, X, Y, 1, -X * y, -Y * y])
        b += [x, y]
    c = np.linalg.solve(np.array(a, float), np.array(b, float))
    return src.transform((box[2] - box[0], box[3] - box[1]), Image.PERSPECTIVE, tuple(c), resample)


def bounds(points, pad=2):
    x0, y0 = np.floor(points.min(0)).astype(int) - pad
    x1, y1 = np.ceil(points.max(0)).astype(int) + pad
    return max(0, int(x0)), max(0, int(y0)), min(W, int(x1)), min(H, int(y1))


PAD = 8                              # that margin, in source px


def padded(im, fill):
    out = Image.new(im.mode, (im.width + 2 * PAD, im.height + 2 * PAD), fill)
    out.paste(im, (PAD, PAD))
    return out


BODY_PAD = Image.new('RGBA', (BW + 2 * PAD, BH + 2 * PAD), tone(150, 141, 124) + (0,))
BODY_PAD.paste(BODY, (PAD, PAD))
SIDE_SMALL = padded(SIDE, 0).reduce(4)


class Phone:
    """The phone as the camera sees it at one moment."""

    def __init__(self, t):
        yaw, pitch, roll, self.scale, u, v, fx, fy = camera(t)
        self.yaw, self.rot = yaw, rotation(yaw, pitch, roll)
        f = project(np.array([[u - SW / 2, v - SH / 2, 0.0]]), self.rot, self.scale, 0, 0)[0]
        self.cx, self.cy = fx - f[0], fy - f[1]
        if 'arrive' in VIDEO:        # not there at first: it is brought in from the side
            start, d, away = VIDEO['arrive']
            self.cx += away * (1 - smooth((t - start) / d))

    def quad(self, x, y, w, h, z=0.0):
        """A rectangle of the screen, in CSS px, where it falls on the frame."""
        c = np.array([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], float) - [SW / 2, SH / 2]
        return project(np.c_[c, np.full(4, z)], self.rot, self.scale, self.cx, self.cy)

    def draw(self, im, t):
        whole = (-EDGE - BUTTON, -EDGE, SW + 2 * EDGE + 2 * BUTTON, SH + 2 * EDGE)
        layers = [self.quad(*whole, z) for z in np.linspace(DEPTH, 0, 7)]
        box = bounds(np.vstack(layers))
        if box[2] - box[0] < 4 or box[3] - box[1] < 4:
            return
        sub = im.crop(box)
        for n, q in enumerate(layers[:-1]):       # the thickness, back to front, lit towards the front
            k = n / 5
            sub.paste(tone(round(34 + 84 * k), round(30 + 74 * k), round(25 + 56 * k)), (0, 0), warp(SIDE_SMALL, q, box, Image.BILINEAR, PAD / 4))
        face = BODY_PAD.copy()
        face.paste(ImageChops.add(glass(t), slide(GLARE, clamp(0.5 + self.yaw / 50))), (GX + PAD, GY + PAD), GLASS_MASK)
        if self.scale < 2.35:                     # fewer source px per frame px: no shimmer on small text
            inset = PAD * 3 / 4
            face = face.resize((face.width * 3 // 4, face.height * 3 // 4), Image.BILINEAR)
        else:
            inset = PAD
        seen = warp(face, layers[-1], box, Image.BICUBIC, inset)
        sub.paste(seen.convert('RGB'), (0, 0), seen.getchannel('A'))
        im.paste(sub, box[:2])


# ---------- the camera ----------
def fast_keys(first):
    """At each cut the phone is swung to the other side; between cuts it settles and drifts in."""
    x = VIDEO.get('beside', 540)
    keys = [(0.0, *first), (FIRST * 0.45, *(v * 0.4 for v in first[:3]), 1.42, 195, 422, x, 1260), (FIRST - 0.22, *(v * 0.25 for v in first[:3]), 1.46, 195, 422, x, 1260)]
    for i, f in enumerate(FEATURES):
        s, d, side = START[i], LENGTH[i], 1 if i % 2 else -1
        if f['cards']:
            boxes = [META[f['screen']]['boxes'][c[0]] for c in f['cards']]
            v = (min(b['y'] for b in boxes) + max(b['y'] + b['h'] for b in boxes)) / 2 - f['scroll'] + BAR
            v, near, far = 422 + (v - 422) * 0.75, 1.9, 1.76
        else:
            v, near, far = 422, 1.5, 1.44
        y = lambda zoom: max(1120, 520 + (v + EDGE) * zoom)     # the phone's top stays under the words
        keys += [(s + 0.03, side * 25, 9, side * 5, far, 195, v, 540 - side * 40, y(far)), (s + 0.38, side * 9, 5, side * 2, near, 195, v, 540, y(near)),
                 (s + d - 0.22, side * 4, 3, side * 0.8, near + 0.07, 195, v, 540, y(near + 0.07))]
    keys += [(END0 + 0.1, 12, 6, 2, 1.55, 195, 422, 540, 1230), (END0 + 0.55, 44, 14, 9, 0.95, 195, 422, 540, 1010)]
    return np.array(keys, float)


def camera_keys():
    """(time, yaw, pitch, roll, zoom, point of the screen in focus, where it lands on the frame)"""
    first = VIDEO.get('pose', (-46, 16, -13, 1.18, 195, 422, 620, 1330))
    second = tuple(round(v * 0.5) for v in first[:3]) + (1.42, 195, 422, 540 + (first[6] - 540) // 4, VIDEO.get('settle', 1240))
    keys = [(0.0, *first), (1.3, *(second if 'pose' in VIDEO else (-24, 9, -6, 1.42, 195, 422, 560, 1240)))]
    if FAST:
        return fast_keys(first)
    for i, f in enumerate(FEATURES):
        s, side, end = START[i], 1 if i % 2 else -1, LENGTH[i]
        if f.get('steps'):           # a finger is at work: the whole phone in sight, turning slowly
            keys += [(s + 0.35, -13, 6, -2, 1.43, 195, 422, 540, 1125), (s + end / 2, 9, 4, 1.5, 1.5, 195, 422, 540, 1155),
                     (s + end - 0.7, -8, 6, -1.5, 1.43, 195, 422, 540, 1125)]
            continue
        boxes = [META[f['screen']]['boxes'][c[0]] for c in f['cards']]
        v = (min(b['y'] for b in boxes) + max(b['y'] + b['h'] for b in boxes)) / 2 - f['scroll'] + BAR
        v = 422 + (v - 422) * 0.75
        low = lambda zoom: max(1080, 520 + (v + EDGE) * zoom)     # the phone's top stays under the words
        keys += [
            (s + 0.35, side * 15, 6, side * 2.5, 2.05, 195, v, 540, low(2.05)),        # in, towards the card
            (s + end - 2.4, side * 21, 9, side * 4, 1.76, 195, v, 540 + side * 26, low(1.76)),  # back, as it comes out
            (s + end - 1, side * 11, 4, side * 1.5, 1.88, 195, v, 540 - side * 10, low(1.88)),
        ]
    keys += [(END0 + 0.1, 8, 6, 1, 1.62, 195, 422, 540, 1230), (END0 + 1.1, 44, 14, 9, 0.95, 195, 422, 540, 1010)]
    return np.array(keys, float)


CAMERA = camera_keys()


def camera(t):
    ts, vals = CAMERA[:, 0], CAMERA[:, 1:]
    if t <= ts[0]:
        p = vals[0].copy()
    elif t >= ts[-1]:
        p = vals[-1].copy()
    else:
        i = int(np.searchsorted(ts, t, 'right')) - 1
        span = ts[i + 1] - ts[i]
        u = (t - ts[i]) / span

        def speed(j):                # through the neighbours, gentled so it never overshoots much
            if j == 0:
                return (vals[1] - vals[0]) / (ts[1] - ts[0])
            if j == len(ts) - 1:
                return np.zeros(8)
            return 0.8 * (vals[j + 1] - vals[j - 1]) / (ts[j + 1] - ts[j - 1])

        p = ((2 * u**3 - 3 * u**2 + 1) * vals[i] + (u**3 - 2 * u**2 + u) * span * speed(i)
             + (3 * u**2 - 2 * u**3) * vals[i + 1] + (u**3 - u**2) * span * speed(i + 1))
    # A hand holds it.
    p[0] += 1.0 * math.sin(t * 1.13) + 0.35 * math.sin(t * 2.7 + 1)
    p[1] += 0.7 * math.sin(t * 0.91 + 1)
    p[2] += 0.45 * math.sin(t * 0.73 + 2)
    p[6] += 5 * math.sin(t * 0.83 + 0.5)
    p[7] += 7 * math.sin(t * 0.97)
    return p


# ---------- the cards ----------
class Card:
    def __init__(self, i, n):
        f = FEATURES[i]
        key, self.y, self.width = f['cards'][n]
        self.out0 = OUT0[i]
        self.i, self.n, self.side = i, n, 1 if i % 2 else -1
        self.box = b = META[f['screen']]['boxes'][key]
        self.r = round(b['r'] * K)
        x, y, w, h = (round(b[k] * K) for k in 'xywh')
        self.size = (w, h)
        self.face = PAGES[f['screen']].crop((x, y, x + w, y + h))
        if b.get('bare'):            # a row of a list, on the page's own black: give it a card's grey
            self.face = ImageChops.lighter(self.face, Image.new('RGB', (w, h), tone(20, 18, 15)))
            for top in (0, h - 8 * K):
                self.face.paste(tone(20, 18, 15), (0, top, w, top + 8 * K))
        self.edge = padded(round_mask(w, h, self.r), 0)
        # A thin edge of glass: bright at the top, gone by the middle, faint again below.
        rim = Image.new('L', (w, h), 0)
        ImageDraw.Draw(rim).rounded_rectangle((1, 1, w - 2, h - 2), self.r, outline=255, width=5)
        fall = np.interp(np.linspace(0, 1, h), [0, 0.5, 1], [1.0, 0.35, 0.6])[:, None]
        rim = Image.fromarray((np.asarray(rim) * fall).astype(np.uint8), 'L')
        self.rim = Image.composite(Image.new('RGB', (w, h), tone(255, 236, 196)), self.face, rim)
        xx = np.arange(w * 3)[None, :] - w * 1.5 + (np.arange(h)[:, None] - h / 2) * 0.5
        shine = (np.exp(-(xx / (w * 0.09)) ** 2) * 62)[..., None] * np.array(tone(255, 242, 214)) / 255
        self.shine = Image.fromarray(shine.astype(np.uint8), 'RGB')

    def quad(self, t, phone):
        """Its corners on the frame, clockwise from top left."""
        e = card_progress(self.i, self.n, t)
        since = t - START[self.i] - STAGGER * self.n
        b = self.box
        start = phone.quad(b['x'], b['y'] - scroll_at(self.i, t) + BAR, b['w'], b['h'])
        # In front of the camera it turns to face it, and keeps breathing.
        half = np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]]) * [b['w'] / 2, b['h'] / 2]
        turn = rotation(self.side * (-5 + 2.6 * (since - 1.2)) + 1.2 * math.sin(t * 1.3 + self.n),
                        2.5 + 1.2 * math.sin(t * 1.1 + self.n * 0.8), self.side * -0.9 + 0.5 * math.sin(t * 0.9))
        zoom = self.width / b['w'] * (1 + 0.012 * (since - 1.4))
        end = project(np.c_[half, np.zeros(4)], turn, zoom, 540 + 4 * math.sin(t * 0.8), self.y + 6 * math.sin(t * 1.2 + self.n * 0.7))
        quad = start + (end - start) * e
        quad[:, 1] -= 46 * math.sin(math.pi * e)  # rises a little on the way, instead of a straight line

        quad[:, 0] += self.side * 1250 * card_exit(self.i, t)
        return quad

    def draw(self, im, t, phone):
        e = card_progress(self.i, self.n, t)
        if e <= 0:
            return
        since = t - START[self.i] - STAGGER * self.n
        quad = self.quad(t, phone)

        # Shadow, at an eighth of the size: it is only ever a blur.
        drop = quad + [0, 20 + 50 * e]
        sh = Image.new('L', (W // 8, H // 8), 0)
        ImageDraw.Draw(sh).polygon([tuple(p / 8) for p in drop], fill=round(215 * min(1, e * 1.6)))
        sh = sh.filter(ImageFilter.GaussianBlur(2 + 5 * e)).resize((W, H), Image.BILINEAR)
        im.paste((0, 0, 0), (0, 0), sh)

        face = Image.blend(self.face, self.rim, min(1, e * 1.5) * 0.8)
        u = (since - self.out0 - 0.45 * PACE) / (1.25 * PACE)
        if 0 < u < 1:
            w, h = self.size
            x = round(w * (2.3 - 2.6 * u))
            x = max(0, min(2 * w, x))
            face = ImageChops.add(face, scaled_rgb(self.shine.crop((x, 0, x + w, h)), math.sin(math.pi * u) ** 0.5))
        box = bounds(quad)
        if box[2] <= box[0] or box[3] <= box[1]:   # swept right off the frame
            return
        whole = face.resize((face.width + 2 * PAD, face.height + 2 * PAD))      # its own colours in the margin, not black
        whole.paste(face, (PAD, PAD))
        whole.putalpha(self.edge)
        face, inset = whole, PAD
        width = np.linalg.norm(quad[1] - quad[0])
        if width < self.size[0] * 0.8:            # still small: average it down before turning it
            face, inset = face.resize((face.width * 3 // 4, face.height * 3 // 4), Image.BILINEAR), PAD * 3 / 4
        seen = warp(face, quad, box, Image.BICUBIC, inset)
        im.paste(seen.convert('RGB'), box[:2], seen.getchannel('A'))


def scaled_rgb(im, a):
    return im.point([round(v * a) for v in range(256)] * 3)


CARDS = [[Card(i, n) for n in range(len(f['cards']))] for i, f in enumerate(FEATURES)]


# ---------- the voice ----------
RATE = 48000


def spoken():
    """Each line voz.py made: when it starts in the video, its sound and the shapes of the mouth."""
    lines = []
    for part, (at, *_) in VIDEO.get('say', {}).items():
        with wave.open(os.path.join(HERE, '..', 'vozes', os.environ['VIDEO'], f'{part}.wav')) as f:
            sound = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32) / 32768
        start, end = (END0, TOTAL) if part == 'end' else (START[part], START[part] + LENGTH[part]) if isinstance(part, int) else (0, FIRST)
        if start + at + len(sound) / RATE > end:
            sys.exit(f'"{part}" needs {at + len(sound) / RATE:.2f} s and has {end - start:.2f}')
        lines.append((start + at, sound, penny.mouth(sound, RATE)))
    return lines


SPOKEN = spoken()


def mouth_at(t):
    for start, _, shapes in SPOKEN:
        n = round((t - start) * 60)
        if 0 <= n < len(shapes):
            return shapes[n]
    return None


def sound_track(path):
    track = np.zeros(round(TOTAL * RATE), np.float32)
    for start, sound, _ in SPOKEN:
        i = round(start * RATE)
        track[i:i + len(sound)] += sound
    with wave.open(path, 'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes((track.clip(-1, 1) * 32767).astype(np.int16).tobytes())


# ---------- the mascot ----------
def takes_at(t):
    """The takes on screen, each with its own time."""
    for take in VIDEO.get('penny', []):
        part = take['part']
        start, end = (0, FIRST) if part == 'hook' else (END0, TOTAL) if part == 'end' else (START[part], START[part] + LENGTH[part])
        if start <= t < end and penny.visible(take, t - start) and ('on' not in take or card_progress(part, take['on'][0], t) > 0.02):
            yield take, t - start


def draw_penny(im, t, phone, part, behind=False):
    for take, u in takes_at(t):
        if take.get('behind', False) != behind or ('card' if 'on' in take else take['part']) != part:
            continue
        unit, (dx, dy, _) = take['size'], penny.offset(take, u)
        floor = None
        if 'on' in take:
            n, along = take['on']
            card = CARDS[take['part']][n]
            q = card.quad(t, phone)
            x, y = q[0] + (q[1] - q[0]) * along
            k = float(np.linalg.norm(q[1] - q[0])) / card.width        # small while the card is still leaving the screen
            unit, dx, dy = unit * k, dx * k, (dy + take.get('sink', 0) * unit) * k
            if behind:
                floor = (q[:2, 1].max() + q[2:, 1].min()) / 2
        else:
            x, y = take['at']
        penny.paste(im, penny.state(take, u, t, mouth_at(t)), x + dx, y + dy, unit, floor)


# ---------- the words ----------
class Words:
    """A small label and a sentence under it, word by word."""

    def __init__(self, text, key, t0, t1, label=None, sign='plus', size=92, top=232, width=900):
        self.t0, self.t1, self.items = t0, t1, []
        f = font('InterDisplay-Bold.otf', size)
        space = f.getlength(' ')
        words = text.split()
        length = lambda ws: f.getlength(' '.join(ws))
        if length(words) <= width:
            lines = [words]
        else:                        # two short sentences sit one above the other; else two even lines
            stops = [n + 1 for n, w in enumerate(words[:-1]) if w.endswith('.')]
            cut = stops[0] if stops else min(range(1, len(words)), key=lambda n: max(length(words[:n]), length(words[n:])))
            lines = [words[:cut], words[cut:]]
        if label:
            self.add(self.spaced(label.upper()), 540, top - 74, t0)
        n = 0
        for row, line in enumerate(lines):
            x = 540 - (sum(f.getlength(w) for w in line) + space * (len(line) - 1)) / 2
            for word in line:
                w = f.getlength(word)
                sprite = Image.new('RGBA', (round(w) + 24, round(size * 1.5)), (KEY[sign] if word.strip('?') in key else IVORY) + (0,))
                m = Image.new('L', sprite.size, 0)
                ImageDraw.Draw(m).text((12, size * 1.1), word, font=f, fill=255, anchor='ls')
                sprite.putalpha(m)
                self.add(sprite, x + w / 2, top + row * size * 1.1 + size * 0.4, t0 + (0.1 + 0.075 * n) * PACE)
                x += w + space
                n += 1

    @staticmethod
    def spaced(text):
        f, gap = font('Inter-SemiBold.otf', 29), 8
        w = sum(f.getlength(c) + gap for c in text) - gap
        m = Image.new('L', (round(w) + 8, 44), 0)
        d, x = ImageDraw.Draw(m), 4
        for c in text:
            d.text((x, 33), c, font=f, fill=255, anchor='ls')
            x += f.getlength(c) + gap
        im = Image.new('RGBA', m.size, GOLD + (0,))
        im.putalpha(m)
        return im

    def add(self, sprite, cx, cy, t):
        self.items.append((sprite, cx, cy, t))

    def presence(self, t):
        return clamp((t - self.t0) / 0.3 / PACE) * (1 - clamp((t - self.t1) / 0.3 / PACE))

    def draw(self, im, t):
        gone = smooth((t - self.t1) / 0.3 / PACE)
        for sprite, cx, cy, start in self.items:
            u = ease_out((t - start) / 0.45 / PACE)
            a = u * (1 - gone)
            if a > 0.004:
                y = cy + 26 * (1 - u) - 14 * gone
                im.paste(sprite, (round(cx - sprite.width / 2), round(y - sprite.height / 2)), scaled(sprite.getchannel('A'), a))


WORDS = [Words(HOOK['text'], HOOK['key'], HOOK['t0'], HOOK['t1'], sign=HOOK.get('sign', 'plus'), size=124, top=250, width=880)] if HOOK else []
WORDS += [Words(text, key, t0, t1, size=124, top=250, width=880) for t0, t1, text, key in VIDEO.get('intro', [])]     # an opening in several lines
for _i, _f in enumerate(FEATURES):
    _s = START[_i]
    WORDS.append(Words(_f['text'], _f['key'], _s + 0.1 * PACE, _s + LENGTH[_i] - 0.42 * PACE, label=_f['label'], sign=_f.get('sign', 'plus'), size=108 if FAST else 92))


# ---------- light, dark and the end ----------
def radial(size, reach, colour):
    yy, xx = np.mgrid[-1:1:size * 1j, -1:1:size * 1j]
    r = np.hypot(xx, yy)
    g = np.exp(-(r / reach) ** 2) * np.clip(1 - r, 0, 1) ** 0.6
    return Image.fromarray((g[..., None] * np.array(colour)).clip(0, 255).astype(np.uint8), 'RGB')


_y = np.linspace(0, 1, H)[:, None, None]
BASE = Image.fromarray((np.array(tone(9, 8, 7)) + _y * np.array(tone(5, 4, 2)) * np.ones((H, W, 1))).astype(np.uint8), 'RGB')
GLOW = radial(480, 0.5, tone(112, 86, 44))
LOGO_GLOW = radial(480, 0.36, tone(178, 140, 76))
_s = np.where(np.arange(860) < 420, 1.0, np.clip(1 - (np.arange(860) - 420) / 440, 0, 1) ** 1.6)
SHADE = Image.fromarray((_s[:, None] * np.ones((1, W)) * 222).astype(np.uint8), 'L')
_yy, _xx = np.mgrid[-1:1:H * 1j, -1:1:W * 1j]
VIGNETTE = Image.fromarray((np.clip((np.hypot(_xx * 0.8, _yy) - 0.62) / 0.75, 0, 1) ** 1.5 * 175).astype(np.uint8), 'L')
_rng = np.random.default_rng(7)
GRAIN = [Image.fromarray(np.repeat(_rng.normal(4, 1.5, (H, W, 1)).round().clip(0, 8).astype(np.uint8), 3, 2), 'RGB') for _ in range(6)]
del _yy, _xx, _y

LOGO_PX = 300
LOGO = Image.open(os.path.join(HERE, '..', '..', '..', 'public', 'icons', 'icon-512.png')).convert('RGB').resize((LOGO_PX, LOGO_PX), Image.LANCZOS)
if MONO:                             # the same mark, its gold turned to white
    LOGO = LOGO.convert('L').point([min(255, round(max(0, v - 18) * 1.62)) for v in range(256)]).convert('RGB')
LOGO_MASK = round_mask(LOGO_PX, LOGO_PX, round(LOGO_PX * 96 / 512))
_lx = np.arange(LOGO_PX * 3)[None, :] - LOGO_PX * 1.5 + (np.arange(LOGO_PX)[:, None] - LOGO_PX / 2) * 0.5
LOGO_SHINE = Image.fromarray((np.exp(-(_lx / 34) ** 2)[..., None] * np.array(tone(150, 138, 112))).astype(np.uint8), 'RGB')
END_NAME = Words('Money OS', set(), END0 + 1.0 * PACE, 999, size=128, top=1090)
END_SLOGAN = Words(SLOGAN, set(), END0 + 1.35 * PACE, 999, size=56, top=1262)
NOTE_FONT = font('Inter-Regular.otf', 27)


def add_glow(im, glow, cx, cy, size, a):
    if a <= 0.01:
        return
    g = scaled_rgb(glow, min(a, 1.0)).resize((size, size), Image.BILINEAR)
    x, y = round(cx - size / 2), round(cy - size / 2)
    box = (max(0, x), max(0, y), min(W, x + size), min(H, y + size))
    im.paste(ImageChops.add(im.crop(box), g.crop((box[0] - x, box[1] - y, box[2] - x, box[3] - y))), box[:2])


def frame(t):
    im = BASE.copy()
    leaving = smooth((t - END0 - 0.1 * PACE) / 0.85 / PACE)
    add_glow(im, GLOW, 540 + 170 * math.sin(t * 0.45), 1000 + 130 * math.cos(t * 0.37), 1900, 0.85 + 0.12 * math.sin(t * 0.9))

    if leaving < 1:
        bare = im.copy() if leaving > 0 else None
        phone = Phone(t)
        phone.draw(im, t)
        i = feature_at(t)
        near = max([card_progress(i, n, t) for n in range(len(CARDS[i]))], default=0) * (1 - card_exit(i, t))
        if near > 0.01:              # the phone steps back: softer and darker
            soft = im.reduce(4).filter(ImageFilter.GaussianBlur(1.7)).resize((W, H), Image.BILINEAR)
            im = Image.blend(im, soft, clamp(near * 1.1))
            im = scaled_rgb(im, 1 - 0.4 * near)
        draw_penny(im, t, phone, 'card', behind=True)
        for card in CARDS[i]:
            card.draw(im, t, phone)
        draw_penny(im, t, phone, 'card')
        draw_penny(im, t, phone, 'hook')
        if bare:
            im = Image.blend(im, bare, leaving)

    im.paste((0, 0, 0), (0, 0), VIGNETTE)
    dark = max(w.presence(t) for w in WORDS)
    if dark > 0:
        im.paste(tone(6, 5, 4), (0, 0), scaled(SHADE, dark))
        for w in WORDS:
            if w.presence(t) > 0:
                w.draw(im, t)

    u = (t - END0) / PACE - 0.7
    if u > 0:
        e = ease_out(u / 0.8)
        cy = 840
        add_glow(im, LOGO_GLOW, 540, cy, round(1180 * (0.7 + 0.3 * e)), e * (0.8 + 0.12 * math.sin(t * 2)))
        logo = LOGO
        s = (u - 0.55) / 1.1
        if 0 < s < 1:
            x = round(LOGO_PX * (2 - 2 * s))
            logo = ImageChops.add(LOGO, LOGO_SHINE.crop((x, 0, x + LOGO_PX, LOGO_PX)))
        px = round(LOGO_PX * (0.84 + 0.16 * e + 0.008 * u * PACE))
        im.paste(logo.resize((px, px), Image.BICUBIC), (540 - px // 2, cy - px // 2), scaled(LOGO_MASK.resize((px, px), Image.BILINEAR), e))
        END_NAME.draw(im, t)
        END_SLOGAN.draw(im, t)
        a = ease_out((u - 1.1) / 0.6)
        if a > 0:
            m = Image.new('L', (520, 50), 0)
            ImageDraw.Draw(m).text((260, 25), NOTE, font=NOTE_FONT, fill=255, anchor='mm')
            im.paste(tone(150, 142, 126), (280, 1500), scaled(m, a))
    draw_penny(im, t, None, 'end')

    # Fine grain, which also keeps the dark gradients from showing steps.
    im = ImageChops.add(im, GRAIN[round(t * FPS) // 2 % len(GRAIN)], 1, -4)
    black = (1.0 if FAST else clamp(t / 0.25)) * clamp((TOTAL - t) / 0.3)
    return im if black >= 1 else scaled_rgb(im, black)


def raw(n):
    return frame(n / FPS).tobytes()


def small(t):
    im = frame(t).resize((405, 720), Image.LANCZOS)
    ImageDraw.Draw(im).text((10, 700), f'{t:.2f}s', font=font('Inter-Medium.otf', 15), fill=(255, 220, 120), anchor='ls')
    return im


def sheet_times():
    """Twelve to sixteen moments: the hook, each feature arriving and open, a change of screen, the end."""
    if FAST:                         # each feature once, when its cards are out
        times = [0.0, FIRST * 0.6, END0 + 0.15, END0 + 2.0]
        for s, d, f in zip(START, LENGTH, FEATURES):
            times += [s + d * p for p in ((0.25, 0.55, 0.85) if f.get('steps') else (0.6,))]
        return sorted(times)
    times = [0.6, 1.8, START[-1] - 0.05, END0 + 0.6, END0 + 3.0]
    for i, f in enumerate(FEATURES):
        if f.get('steps'):
            times += [START[i] + at for at in (0.4, 1.9, 2.65, 4.6, 5.3)]
        else:
            times += [START[i] + at for at in ((0.95, 2.2) if len(FEATURES) > 3 and i != (2 if len(FEATURES) > 4 else 0) else (0.95, 2.2, LENGTH[i] - 0.7))]
    return sorted(times)


def main():
    preview = os.environ.get('PREVIEW')
    times = sheet_times() if preview == 'sheet' else [float(x) for x in preview.split(',')] if preview else [n / FPS for n in range(round(TOTAL * FPS))]
    penny.render([penny.state(take, u, t, mouth_at(t)) for t in times for take, u in takes_at(t)])
    with Pool(os.cpu_count()) as pool:
        if preview == 'sheet':
            stills = pool.map(small, times, chunksize=1)
            rows = math.ceil(len(stills) / 4)
            sheet = Image.new('RGB', (4 * 413 + 8, rows * 728 + 8), (60, 56, 48))
            for i, still in enumerate(stills):
                sheet.paste(still, (8 + i % 4 * 413, 8 + i // 4 * 728))
            out = os.environ.get('OUT', os.path.join(FINAL, NAME + '-folha.jpg'))
            sheet.save(out, quality=90)
            return print(out)
        if preview:
            for t, im in zip(times, pool.map(frame, times, chunksize=1)):
                im.save(f"{os.environ.get('OUT', '/tmp/frame')}-{t:05.2f}.png")
            return
        out = os.environ.get('OUT', os.path.join(FINAL, NAME + '.mp4'))
        silence = ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
        voice = os.path.join(tempfile.mkdtemp(), 'voice.wav')
        if SPOKEN:
            sound_track(voice)
        encoder = subprocess.Popen(
            ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
             *(['-i', voice] if SPOKEN else silence), '-shortest',
             '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
             '-c:v', 'libx264', '-preset', 'medium', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-movflags', '+faststart', out],
            stdin=subprocess.PIPE)
        count = round(TOTAL * FPS)
        for n, data in enumerate(pool.imap(raw, range(count), chunksize=4)):
            encoder.stdin.write(data)
            if n % 120 == 0:
                print(f'{n}/{count}', flush=True)
        encoder.stdin.close()
        if encoder.wait() != 0:
            sys.exit('ffmpeg failed')
        print(out)


if __name__ == '__main__':
    main()
