"""Read the layers ("passes") Blender saved into one multi-layer OpenEXR file."""
import numpy as np
import OpenEXR


def load(path):
    """Return {pass name: float32 array (H, W, C)}, e.g. 'Diffuse Color', 'Normal', 'Depth'."""
    out = {}
    with OpenEXR.File(path) as f:
        for part in f.parts:
            for name, ch in part.channels.items():
                px = np.asarray(ch.pixels, dtype=np.float32)
                if px.ndim == 2:
                    px = px[..., None]
                key = name.split('.', 1)[1] if '.' in name else name      # drop the view-layer name
                base, _, comp = key.rpartition('.')
                if base and comp in ('X', 'Y', 'Z', 'R', 'G', 'B', 'A'):  # one file channel per component
                    out[base] = px if base not in out else np.concatenate([out[base], px], axis=2)
                else:
                    out[key] = px
    return out
