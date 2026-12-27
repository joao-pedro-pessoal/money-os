"""Penny in a video: where it is and what it is doing at each moment.

A video in anuncios.py may have `penny`, a list of takes. A take belongs to a part of the
video (`part`: 'hook', 'end' or the number of a feature) and its times count from there.

  at=(x, y)              where it touches the ground on the frame, or
  on=(card, u)           the card it is on, `u` along the card's top edge: it goes where the card goes
  size                   px per unit; the coin is two units across (see ../mascote/penny.mjs)
  keys=[(t, pose, face)] what it does from then on
  drop=(t, d, height)    falls in, landing at t + d, turning like a tossed coin
  jumps=[(t, d, height, turns)]
  leave=(t, d, x, y)     whisked off by that much
  rise=(t, d, units)     comes up from behind, by that much
  sink                   units it stands below the edge; behind=True draws it before the cards
  friend=True            one of the other coins: eyes, and nothing else

The pictures come from ../mascote/render.cjs, each named after what is in it, so changing a
take only draws what changed.
"""
import hashlib
import json
import math
import os
import subprocess
import tempfile

from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
MASCOT = os.path.join(HERE, '..', 'mascote')
FOLDER = os.environ.get('PENNY_DIR', os.path.join(tempfile.gettempdir(), 'penny'))
LEFT, TOP, TALL = 2.1, 3.8, 4.8       # VIEW in penny.mjs: from the canvas's corner to its origin, and its height
CLOSED = {'happy', 'calm', 'shy'}     # faces with no eyelid to blink
_source = b''.join(open(os.path.join(MASCOT, f), 'rb').read() for f in ('penny.mjs',))


def _unit(t, start, d):
    return min(1.0, max(0.0, (t - start) / d))


def _overshoot(u):
    return 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2


def offset(take, t):
    """(x, y) in px away from its place, and how far it has turned."""
    x = y = spin = 0.0
    if 'drop' in take:
        start, d, height = take['drop']
        u = _unit(t, start, d)
        y -= height * (1 - u * u)
        spin += (1 - u) * 4 * math.pi
    for start, d, height, turns in take.get('jumps', []):
        u = _unit(t, start, d)
        y -= height * 4 * u * (1 - u)
        spin += u * u * (3 - 2 * u) * turns * 2 * math.pi
    if 'rise' in take:
        start, d, units = take['rise']
        y += units * take['size'] * (1 - _overshoot(_unit(t, start, d)))
    if 'leave' in take:
        start, d, dx, dy = take['leave']
        u = _unit(t, start, d) ** 2
        x, y, spin = x + dx * u, y + dy * u, spin + u * 6 * math.pi
    return x, y, spin


def visible(take, t):
    return t >= take.get('drop', (0,))[0] and ('leave' not in take or t < take['leave'][0] + take['leave'][1])


def state(take, t, clock):
    """What draw() in penny.mjs needs. `clock` is the video's time, for what never stops moving."""
    height = round(take['size'] * TALL * 1.2 / 8) * 8
    spin = offset(take, t)[2] % (2 * math.pi)
    if take.get('friend'):
        sway = 0.22 * math.sin(clock * 2.1 + take['size'])
        return dict(height=height, friend=True, face=take.get('face', 'plain'), spin=round(spin + sway, 2), lid=0)
    keys = take['keys']
    n = max([i for i, k in enumerate(keys) if t >= k[0]], default=0)
    start, pose, face = keys[n]
    changes = [k[0] for i, k in enumerate(keys) if i and k[2] != keys[i - 1][2]]
    lid = max([1 - abs(t - c) / 0.07 for c in changes + [round(t / 2.3) * 2.3 + 0.9]] + [0])
    landed = [e[0] + e[1] for e in ([take['drop']] if 'drop' in take else []) + take.get('jumps', []) if t >= e[0] + e[1]]
    return dict(height=height, pose=pose, before=keys[n - 1][1] if n else pose, mix=round(_overshoot(_unit(t, start, 0.26)), 3) if n else 1, face=face,
                lid=0 if face in CLOSED else round(max(0, lid), 2), spin=round(spin, 3), turn=take.get('turn', 0), t=round(clock, 3), kick=round(t - max(landed), 3) if landed else 9)


def picture(s):
    return hashlib.sha1(json.dumps(s, sort_keys=True).encode() + _source).hexdigest()[:20]


def render(states):
    """Draws the pictures that are not there yet."""
    frames = {picture(s): s for s in states}
    if not frames:
        return
    os.makedirs(FOLDER, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', suffix='.json') as plan:
        json.dump(dict(frames=[dict(name=k, state=s) for k, s in frames.items()]), plan)
        plan.flush()
        subprocess.run(['node', os.path.join(MASCOT, 'render.cjs'), plan.name, FOLDER], check=True)


def paste(im, s, x, y, unit, floor=None):
    """Puts it on the frame with its origin at (x, y), `unit` px per unit, over its own soft shadow.

    Nothing is drawn below `floor`: behind a card, the legs must not come out under it.
    """
    sprite = Image.open(os.path.join(FOLDER, picture(s) + '.png'))
    k = unit * TALL / sprite.height
    size = (max(1, round(sprite.width * k)), max(1, round(sprite.height * k)))
    sprite = sprite.convert('RGBa').resize(size, Image.LANCZOS).convert('RGBA')
    left, top = round(x - LEFT * unit), round(y - TOP * unit)
    if floor is not None:
        sprite = sprite.crop((0, 0, sprite.width, max(1, min(sprite.height, round(floor - top)))))
        size = sprite.size
    alpha = sprite.getchannel('A')
    shadow = alpha.reduce(4).filter(ImageFilter.GaussianBlur(unit / 28)).resize(size, Image.BILINEAR).point([round(v * 0.55) for v in range(256)])
    im.paste((0, 0, 0), (left + round(unit * 0.05), top + round(unit * 0.16)), shadow)
    im.paste(sprite.convert('RGB'), (left, top), alpha)
