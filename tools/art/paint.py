"""Turn the layers rendered by scene.py into a pencil-and-watercolour illustration.

The 3D render only supplies facts -- which object is where, its local colour, how much
light reaches it. Everything that makes the picture look painted happens here:

  * colour is laid down as transparent washes on warm paper (pigment pools at the edges
    of a wash and settles into the grain of the paper),
  * shadows are separate cool glazes rather than darker versions of the local colour,
  * outlines are drawn as soft pencil lines that wobble and break up on the paper tooth,
  * near the frame the washes stop short and the lines run on a little, like a sketch.

    python tools/art/paint.py build/art/face.exr build/art/face.png

Needs numpy, opencv-python-headless, Pillow and OpenEXR (see tools/requirements.txt).
"""
import argparse
import json
import os

import cv2
import numpy as np

import exr

PAPER = np.array([1.0, 0.992, 0.969], np.float32)          # #fffdf7, the card colour of the page (sRGB)
GRAPHITE = np.array([0.33, 0.29, 0.27], np.float32)        # pencil colour (sRGB)

# How strongly an outline is drawn where one kind of object meets another.
LINE_WEIGHT = {'paper': 0.55, 'desk': 0.0, 'skin': 0.95, 'cloth': 1.0, 'default': 0.9}
# Shadow glaze colours (sRGB multipliers): half-tone and full shadow.
GLAZE = {
    'default': ((0.90, 0.89, 0.93), (0.72, 0.71, 0.84)),
    'skin': ((0.95, 0.88, 0.85), (0.84, 0.70, 0.68)),
    'paper': ((0.94, 0.93, 0.96), (0.83, 0.82, 0.90)),
    'desk': ((0.92, 0.90, 0.92), (0.74, 0.70, 0.80)),
}


# ---------------------------------------------------------------- small tools
def to_linear(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055).astype(np.float32)


def noise(shape, cell, rng, octaves=1):
    """Smooth random field in 0..1; `cell` is the size of a blob in pixels."""
    h, w = shape
    out = np.zeros(shape, np.float32)
    amp, total = 1.0, 0.0
    for o in range(octaves):
        c = max(cell / (2 ** o), 1.0)
        small = rng.random((int(h / c) + 3, int(w / c) + 3)).astype(np.float32)
        big = cv2.resize(small, (int(small.shape[1] * c), int(small.shape[0] * c)), interpolation=cv2.INTER_CUBIC)
        oy, ox = rng.integers(0, int(c) + 1, 2)
        out += amp * big[oy:oy + h, ox:ox + w]
        total += amp
        amp *= 0.5
    return np.clip(out / total, 0, 1)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(img, sigma):
    return cv2.GaussianBlur(img, (0, 0), sigma) if sigma > 0 else img


def lum(rgb):
    return rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)


# ---------------------------------------------------------------- the painting
def paint(passes, registry, seed=11, scale=1.0):
    """passes: dict from exr.load(); registry: {index: {name, cls, group}}.
    `scale` is how many rendered pixels make one pixel of a 1600-wide picture (stroke widths follow it).
    Returns (colour without outlines, outline strength, per-pixel class id map) -- all at render size."""
    rng = np.random.default_rng(seed)
    albedo = np.clip(passes['Diffuse Color'][..., :3], 0.0, 1.0)
    light = lum(passes['Diffuse Direct'][..., :3] + passes['Diffuse Indirect'][..., :3])
    ids = np.rint(passes['Object Index'][..., 0]).astype(np.int32)
    depth = passes['Depth'][..., 0]
    normal = passes['Normal'][..., :3]
    pos = passes['Position'][..., :3]
    h, w = ids.shape
    s = scale * w / 1600.0                                    # stroke scale in pixels

    # A hand does not draw straight lines: bend everything a little, the same way for every layer.
    amp = 1.5 * s
    gy, gx = np.mgrid[0:h, 0:w].astype(np.float32)
    mx = gx + (noise((h, w), 70 * s, rng, 2) - 0.5) * 2 * amp
    my = gy + (noise((h, w), 70 * s, rng, 2) - 0.5) * 2 * amp

    def warp(img, nearest=False):
        return cv2.remap(img, mx, my, cv2.INTER_NEAREST if nearest else cv2.INTER_LINEAR,
                         borderMode=cv2.BORDER_REPLICATE)

    albedo, light, depth, normal, pos = (warp(a) for a in (albedo, light, depth, normal, pos))
    ids = warp(ids.astype(np.float32), nearest=True).astype(np.int32)

    max_id = int(ids.max()) + 1
    cls_names = sorted({v['cls'] for v in registry.values()} | {'default'})
    cls_of = np.zeros(max_id + 1, np.int32)
    group_names = sorted({v['group'] for v in registry.values()})
    group_of = np.full(max_id + 1, -1, np.int32)
    for k, v in registry.items():
        if int(k) <= max_id:
            cls_of[int(k)] = cls_names.index(v['cls'])
            group_of[int(k)] = group_names.index(v['group'])
    cls = cls_of[ids]
    grp = group_of[ids]

    def is_cls(*names):
        return np.isin(cls, [cls_names.index(n) for n in names if n in cls_names])

    desk, paper_m = is_cls('desk'), is_cls('paper')

    # ---- the paper everything is painted on
    tooth = 0.6 * blur(rng.random((h, w)).astype(np.float32), 0.9 * s) + 0.4 * noise((h, w), 5 * s, rng)
    tooth = (tooth - tooth.mean()) / (tooth.std() + 1e-6)      # ~N(0,1): hills and valleys of the sheet

    # ---- washes: transparent colour on white paper
    # wood grain for the desk, laid out on the desk itself so that it follows the perspective
    streak_rng = np.random.default_rng(seed + 1)
    table = streak_rng.random((64, 2048)).astype(np.float32)
    u = np.clip((pos[..., 0] + 1.0) * 6.0, 0, 62.99)
    v = np.clip((pos[..., 1] + 1.0) * 260.0, 0, 2046.99) % 2047
    grain = cv2.remap(blur(table, 1.2), v.astype(np.float32), u.astype(np.float32), cv2.INTER_LINEAR)
    grain = (grain - grain.mean()) / (grain.std() + 1e-6)

    # distance from the edge of each wash (pigment gathers there as the wash dries)
    edge_any = np.zeros((h, w), bool)
    edge_any[:, 1:] |= ids[:, 1:] != ids[:, :-1]
    edge_any[1:, :] |= ids[1:, :] != ids[:-1, :]
    dist = cv2.distanceTransform((~edge_any).astype(np.uint8), cv2.DIST_L2, 3)
    pooling = np.exp(-dist / (2.6 * s))
    pooling *= 0.55 + 0.9 * noise((h, w), 40 * s, rng)

    variation = noise((h, w), 180 * s, rng, 3) - 0.5           # uneven loading of the brush
    blooms = smoothstep(0.62, 0.9, noise((h, w), 120 * s, rng, 2))   # where water pushed pigment aside
    strokes = cv2.resize(rng.random((max(h // int(26 * s), 2), 6)).astype(np.float32), (w, h),
                         interpolation=cv2.INTER_CUBIC) - 0.5  # long sideways pulls of a flat brush

    density = 0.80 + 0.24 * variation - 0.12 * blooms + 0.30 * pooling + 0.045 * tooth
    density = np.where(desk, density + 0.040 * grain + 0.10 * strokes - 0.03, density)
    density = np.where(paper_m, 1.0 + 0.02 * tooth, density)   # the form is printed, not painted
    density = np.clip(density, 0.35, 1.6)
    soft = blur(albedo, 0.7 * s)
    colour = np.exp(density[..., None] * np.log(np.clip(soft, 1e-3, 1.0)))

    # ---- shadows: glazes laid over the dry washes
    ref = np.percentile(light[desk], 80) if desk.any() else np.percentile(light, 80)
    shade = blur(light / max(ref, 1e-6), 1.2 * s)
    shade = shade + (noise((h, w), 26 * s, rng, 2) - 0.5) * 0.07   # an unsteady brush edge
    half = 1.0 - smoothstep(0.74, 0.93, shade)
    full = 1.0 - smoothstep(0.42, 0.66, shade)
    glaze = np.ones((h, w, 3), np.float32)
    for name in set(GLAZE) | {'default'}:
        t1, t2 = (to_linear(np.array(t, np.float32)) for t in GLAZE.get(name, GLAZE['default']))
        m = is_cls(name) if name != 'default' else ~is_cls(*[n for n in GLAZE if n != 'default'])
        g = (1 - half[..., None] * 0.55 * (1 - t1)) * (1 - full[..., None] * (1 - t2))
        glaze = np.where(m[..., None], g, glaze)
    rim = np.clip(np.abs(cv2.Laplacian(blur(full, 1.5 * s), cv2.CV_32F)) * 14 * s, 0, 1)   # glaze edge dries darker
    colour = colour * glaze * (1 - 0.10 * rim[..., None])
    colour = colour * (1 - 0.018 * np.clip(tooth, -2, 2)[..., None] * (1 - lum(colour))[..., None] * 2.2)

    # ---- pencil outlines
    def diff(a, axis):
        d = np.zeros((h, w), np.float32)
        if axis == 1:
            d[:, 1:] = a[:, 1:] - a[:, :-1]
        else:
            d[1:, :] = a[1:, :] - a[:-1, :]
        return d

    line = np.zeros((h, w), np.float32)
    weight_of = np.array([LINE_WEIGHT.get(n, LINE_WEIGHT['default']) for n in cls_names], np.float32)
    wmap = weight_of[cls]
    for axis in (0, 1):
        sl_a = (slice(None), slice(1, None)) if axis == 1 else (slice(1, None), slice(None))
        sl_b = (slice(None), slice(None, -1)) if axis == 1 else (slice(None, -1), slice(None))
        other_group = np.zeros((h, w), bool)
        other_group[sl_a] = grp[sl_a] != grp[sl_b]
        other_obj = np.zeros((h, w), bool)
        other_obj[sl_a] = ids[sl_a] != ids[sl_b]
        pair_w = np.zeros((h, w), np.float32)
        pair_w[sl_a] = np.maximum(wmap[sl_a], wmap[sl_b])
        # a jump in depth inside one object: one part passes in front of another
        d2 = np.abs(cv2.Sobel(cv2.Sobel(depth, cv2.CV_32F, int(axis == 1), int(axis == 0), ksize=1),
                              cv2.CV_32F, int(axis == 1), int(axis == 0), ksize=1))
        jump = np.abs(diff(depth, axis)) > 0.0035
        fold = (d2 > 0.0016) & jump
        # a sharp crease: neighbouring surfaces face different ways
        crease = np.zeros((h, w), np.float32)
        crease[sl_a] = 1.0 - np.sum(normal[sl_a] * normal[sl_b], axis=-1)
        line = np.maximum(line, np.where(other_group, pair_w, 0))
        line = np.maximum(line, np.where(other_obj & ~other_group, 0.6 * pair_w, 0))
        line = np.maximum(line, np.where(fold & ~other_obj, 0.85 * wmap, 0))
        line = np.maximum(line, np.where(~other_obj & ~fold, smoothstep(0.30, 0.75, crease) * 0.5 * wmap, 0))
    pressure = 0.55 + 0.65 * noise((h, w), 55 * s, rng, 2)                 # the hand presses unevenly
    heavier = 1.0 + 0.35 * (1 - np.clip(shade, 0, 1))                      # ...and harder on the shadow side
    line = blur(line, 0.75 * s) * 2.1 * pressure * heavier
    skip = 0.5 * tooth + 0.5 * (noise((h, w), 3.0 * s, rng) - 0.5) * 4
    line = np.clip(line, 0, 1) * np.clip(0.86 + 0.11 * skip, 0.45, 1.1)    # graphite skips the valleys
    # the outline is drawn first and the colour never lands exactly inside it
    off = 1.1 * s
    line = cv2.remap(line, gx + (noise((h, w), 220 * s, rng) - 0.5) * 2 * off,
                     gy + (noise((h, w), 220 * s, rng) - 0.5) * 2 * off, cv2.INTER_LINEAR)
    return colour.astype(np.float32), np.clip(line, 0, 1).astype(np.float32), tooth


def compose(colour, line, tooth, seed=5, vignette=True, margin=0.042):
    """Put outlines over colour and let the picture fade into the paper towards the frame."""
    h, w = line.shape
    rng = np.random.default_rng(seed)
    paper = to_linear(PAPER)
    graphite = to_linear(GRAPHITE)
    if vignette:
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        edge = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy)) / min(h, w)
        ragged = edge + (noise((h, w), 0.17 * min(h, w), rng, 2) - 0.5) * 0.060 \
            + (noise((h, w), 0.035 * min(h, w), rng) - 0.5) * 0.010
        s_px = w / 1600.0
        wash_alpha = blur(smoothstep(margin - 0.012, margin + 0.012, ragged), 2.0 * s_px)   # a wet brush edge
        line_alpha = smoothstep(margin * 0.62, margin * 0.98, ragged)   # the pencil stops a touch before the colour
    else:
        wash_alpha = line_alpha = np.ones((h, w), np.float32)
    img = paper * (1 - wash_alpha[..., None]) + colour * paper * wash_alpha[..., None]
    k = (line * line_alpha * 0.82)[..., None]
    img = img * (1 - k) + img * graphite * k
    # the sheet itself: a faint unevenness everywhere
    img = img * (1 + 0.010 * np.clip(tooth, -2.5, 2.5)[..., None])
    return to_srgb(img)


def load_registry(path):
    with open(path) as fh:
        return json.load(fh)['objects']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('exr')
    ap.add_argument('out')
    ap.add_argument('--seed', type=int, default=11)
    ap.add_argument('--no-vignette', action='store_true')
    args = ap.parse_args()
    passes = exr.load(args.exr)
    registry = load_registry(os.path.splitext(args.exr)[0] + '.json')
    colour, line, tooth = paint(passes, registry, seed=args.seed)
    img = compose(colour, line, tooth, vignette=not args.no_vignette)
    cv2.imwrite(args.out, cv2.cvtColor((img * 255 + 0.5).astype(np.uint8), cv2.COLOR_RGB2BGR))


if __name__ == '__main__':
    main()
