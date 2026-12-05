"""Render and paint both illustrations and write the web-sized files into public/img/.

    python tools/art/build.py                     # final quality (a few minutes on a laptop CPU)
    python tools/art/build.py --width 1200 --samples 16 --work /tmp/art-draft --out /tmp/art-draft/out   # quick draft

The two pictures share every random number (same brush marks, same paper grain), so the desk is
identical in both and only what differs between the settings changes when the page cross-fades.
"""
import argparse
import os
import subprocess
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE)
import exr      # noqa: E402
import paint    # noqa: E402

WIDTHS = (640, 960, 1280, 1920)
ASPECT = (5, 4)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--width', type=int, default=2400, help='width of the master render in pixels')
    ap.add_argument('--samples', type=int, default=64)
    ap.add_argument('--work', default=os.path.join(ROOT, 'build', 'art'), help='scratch folder for renders')
    ap.add_argument('--out', default=os.path.join(ROOT, 'public', 'img'))
    ap.add_argument('--skip-render', action='store_true', help='reuse the .exr files already in --work')
    args = ap.parse_args()
    os.makedirs(args.work, exist_ok=True)
    os.makedirs(args.out, exist_ok=True)

    for variant in ('face', 'phone'):
        exr_path = os.path.join(args.work, f'{variant}.exr')
        if not args.skip_render:
            subprocess.run([sys.executable, os.path.join(HERE, 'scene.py'), '--variant', variant, '--width',
                            str(args.width), '--aspect', f'{ASPECT[0]}:{ASPECT[1]}', '--samples', str(args.samples),
                            '--out', args.work], check=True)
        passes = exr.load(exr_path)
        registry = paint.load_registry(os.path.splitext(exr_path)[0] + '.json')
        colour, line, tooth = paint.paint(passes, registry)
        img = paint.compose(colour, line, tooth)
        master = Image.fromarray((img * 255 + 0.5).astype(np.uint8))
        master.save(os.path.join(args.work, f'{variant}.png'))
        for w in WIDTHS:
            if w > master.width:
                continue
            small = master.resize((w, round(w * ASPECT[1] / ASPECT[0])), Image.LANCZOS)
            small.save(os.path.join(args.out, f'desk-{variant}-{w}.avif'), 'AVIF', quality=58, speed=3)
            small.save(os.path.join(args.out, f'desk-{variant}-{w}.webp'), 'WEBP', quality=80, method=6)
        print(variant, 'done')


if __name__ == '__main__':
    main()
