# SPDX-License-Identifier: GPL-3.0-or-later
"""Desk scene for the Resilience Atelier workplace sample.

Builds one desk twice -- "face" (a colleague points at a field with a pencil) and
"phone" (the same desk, but only a phone) -- and renders the data layers that
paint.py turns into a pencil-and-watercolour illustration.

Run with a Python environment that has Blender's `bpy` module (see tools/README.md):

    python tools/art/scene.py --variant face --width 1200 --out build/art

Units are metres. The desk top is z = 0; +y points away from the reader.
"""
import argparse
import json
import math
import os
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from PIL import Image, ImageDraw, ImageFilter

R = math.radians
LIGHT = (0.52, 0.34, -0.78)      # from behind the reader's left shoulder, so shadows leave the form clear
ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets')


# ---------------------------------------------------------------- helpers
def srgb(hex_or_rgb):
    """sRGB hex (#rrggbb) -> linear RGBA tuple for Blender colour inputs."""
    if isinstance(hex_or_rgb, str):
        h = hex_or_rgb.lstrip('#')
        rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    else:
        rgb = list(hex_or_rgb)
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    return (*lin, 1.0)


REGISTRY = {}          # pass_index -> {name, cls}
_next_index = [1]


def register(obj, cls, group=None):
    """Give the object its own index so paint.py can find its outline and paint class."""
    idx = _next_index[0]
    _next_index[0] += 1
    obj.pass_index = idx
    REGISTRY[idx] = {'name': obj.name, 'cls': cls, 'group': group or obj.name}
    return obj


def matte(name, colour, image=None, emit=False):
    """A fully matte material: paint.py does the shading, so no gloss is wanted here."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = srgb(colour)
    bsdf.inputs['Roughness'].default_value = 1.0
    for key in ('Specular IOR Level', 'Specular'):
        if key in bsdf.inputs:
            bsdf.inputs[key].default_value = 0.0
    if image is not None:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = image
        tex.extension = 'EXTEND'
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    return m


def skin_material(name, colour, nail_colour):
    """Skin whose fingernails (the 'nail' attribute painted on the mesh) are a lighter wash."""
    m = matte(name, colour)
    nt = m.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    attr = nt.nodes.new('ShaderNodeAttribute')
    attr.attribute_name = 'nail'
    edge = nt.nodes.new('ShaderNodeMapRange')
    edge.interpolation_type = 'SMOOTHSTEP'
    edge.inputs['From Min'].default_value, edge.inputs['From Max'].default_value = 0.16, 0.34
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'

    def socket(sockets, name, kind):          # the Mix node has one socket of each name per data type
        return next(sk for sk in sockets if sk.name == name and sk.type == kind)

    socket(mix.inputs, 'A', 'RGBA').default_value = srgb(colour)
    socket(mix.inputs, 'B', 'RGBA').default_value = srgb(nail_colour)
    nt.links.new(attr.outputs['Fac'], edge.inputs['Value'])
    nt.links.new(edge.outputs['Result'], socket(mix.inputs, 'Factor', 'VALUE'))
    nt.links.new(socket(mix.outputs, 'Result', 'RGBA'), bsdf.inputs['Base Color'])
    return m


def new_object(name, bm, material=None, smooth=True):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if material is not None:
        me.materials.append(material)
    return ob


def pil_to_image(name, pil):
    """Hand a PIL image to Blender as a packed texture."""
    pil = pil.convert('RGBA')
    w, h = pil.size
    img = bpy.data.images.new(name, w, h, alpha=True)
    arr = np.asarray(pil, dtype=np.float32)[::-1] / 255.0
    img.pixels.foreach_set(arr.ravel())
    img.pack()
    return img


# ---------------------------------------------------------------- textures
INK = '#6f7a76'          # printed rules on the form
INK_STRONG = '#4d5955'
PAPER = '#fbf8ef'
FIELD = '#5b7da6'        # the three date fields: the shaded entry boxes of a Japanese form
FIELD_FILL = '#dbe7f3'


def form_texture(scale=10):
    """An office form with no words or digits: rules, a table, stamp boxes and three
    date fields (boxes split into three cells). 297 x 210 mm, `scale` px per mm."""
    ss = 2
    k = scale * ss
    W, H = 297 * k, 210 * k
    im = Image.new('RGB', (W, H), PAPER)
    d = ImageDraw.Draw(im)

    def mm(v):
        return int(round(v * k))

    def line(x0, y0, x1, y1, w=0.35, c=INK):
        d.line([mm(x0), mm(y0), mm(x1), mm(y1)], fill=c, width=max(1, mm(w)))

    def bar(x, y, w, h, c=INK):
        d.rounded_rectangle([mm(x), mm(y), mm(x + w), mm(y + h)], radius=mm(h / 2), fill=c)

    def box(x, y, w, h, lw=0.35, c=INK, fill=None, r=0.0):
        d.rounded_rectangle([mm(x), mm(y), mm(x + w), mm(y + h)], radius=mm(r), outline=c,
                            width=max(1, mm(lw)), fill=fill)

    def date_field(x, y, w=66, h=14):
        box(x, y, w, h, lw=1.3, c=FIELD, fill=FIELD_FILL, r=2.4)
        for i in (1, 2):
            cx = x + w * i / 3
            line(cx, y + 3.2, cx, y + h - 3.2, w=0.85, c=FIELD)

    # heading, and the date the form was written
    bar(18, 17, 92, 7.5, INK_STRONG)
    bar(18, 29, 56, 2.6, '#a3aca8')
    date_field(213, 14)
    line(18, 40, 279, 40, w=0.8, c=INK_STRONG)

    # a four-row table; the second row holds a date
    top, rowh = 49, 17.5
    box(18, top, 261, rowh * 4, lw=0.5, c=INK_STRONG)
    line(72, top, 72, top + rowh * 4, w=0.4)
    label_w = (30, 38, 26, 34)
    value_w = (150, 0, 118, 176)
    for i in range(4):
        y = top + rowh * i
        if i:
            line(18, y, 279, y, w=0.4)
        bar(24, y + rowh / 2 - 1.6, label_w[i], 3.2, '#8e9995')
        if value_w[i]:
            bar(80, y + rowh / 2 - 1.3, value_w[i], 2.6, '#c3cac6')
    date_field(148, top + rowh + (rowh - 14) / 2)
    bar(80, top + rowh + rowh / 2 - 1.3, 52, 2.6, '#c3cac6')

    # a few lines of running text
    for i, w in enumerate((236, 252, 168)):
        bar(18, 131 + i * 9.5, w, 2.6, '#c3cac6')

    # the signature line with its date, and the stamp boxes
    bar(88, 177.7, 20, 2.6, '#a3aca8')
    date_field(114, 172)
    for i in range(3):
        x = 213 + i * 22
        box(x, 163, 22, 6, lw=0.45, c=INK_STRONG)
        box(x, 169, 22, 22, lw=0.45, c=INK_STRONG)
        bar(x + 5, 164.8, 12, 2.2, '#a3aca8')
    return im.resize((W // ss, H // ss), Image.LANCZOS)


def phone_screen_texture(scale=10):
    """A call in progress, drawn without words: the other person, their voice, hang up."""
    ss = 3
    k = scale * ss
    w_mm, h_mm = 64.0, 138.0
    W, H = int(w_mm * k), int(h_mm * k)
    im = Image.new('RGB', (W, H), '#dcebe3')
    d = ImageDraw.Draw(im)

    def mm(v):
        return int(round(v * k))

    for y in range(H):                                   # soft top-to-bottom wash
        t = y / H
        c = tuple(int(a + (b - a) * t) for a, b in zip((226, 240, 232), (201, 224, 213)))
        d.line([0, y, W, y], fill=c)
    sheen = Image.new('L', (W, H), 0)                    # light falling across the glass
    ImageDraw.Draw(sheen).polygon([(int(W * 0.50), 0), (int(W * 0.86), 0), (int(W * 0.30), H), (0, H), (0, int(H * 0.86))],
                                  fill=38)
    im.paste(Image.new('RGB', (W, H), '#f4faf6'), mask=sheen.filter(ImageFilter.GaussianBlur(W * 0.05)))
    d = ImageDraw.Draw(im)
    cx = w_mm / 2
    d.rounded_rectangle([mm(cx - 9), mm(4.2), mm(cx + 9), mm(6.6)], radius=mm(1.2), fill='#9db9ac')
    # the other person
    d.ellipse([mm(cx - 17), mm(22), mm(cx + 17), mm(56)], fill='#8fb5a3')
    d.ellipse([mm(cx - 6.2), mm(28.5), mm(cx + 6.2), mm(40.9)], fill='#eef6f1')
    d.chord([mm(cx - 12.5), mm(43), mm(cx + 12.5), mm(68)], 180, 360, fill='#eef6f1')
    d.ellipse([mm(cx - 17), mm(22), mm(cx + 17), mm(56)], outline='#6f9a87', width=mm(0.9))
    # their voice
    heights = (5, 12, 19, 26, 15, 21, 9, 14, 6)
    for i, h in enumerate(heights):
        x = cx + (i - (len(heights) - 1) / 2) * 5.4
        d.rounded_rectangle([mm(x - 1.25), mm(84 - h / 2), mm(x + 1.25), mm(84 + h / 2)],
                            radius=mm(1.25), fill='#3f6a5b')
    # mute, hang up, speaker: three round buttons as on any call screen
    for dx in (-21.5, 21.5):
        d.ellipse([mm(cx + dx - 7), mm(110.5), mm(cx + dx + 7), mm(124.5)], fill='#a3c3b4')
        d.ellipse([mm(cx + dx - 2.6), mm(114.9), mm(cx + dx + 2.6), mm(120.1)], fill='#e6f1eb')
    d.ellipse([mm(cx - 9.5), mm(108), mm(cx + 9.5), mm(127)], fill='#c8694a')
    # a telephone receiver lying face down: the usual sign for ending a call
    d.arc([mm(cx - 6.2), mm(114.6), mm(cx + 6.2), mm(124.6)], 198, 342, fill='#fbeee6', width=mm(2.5))
    for sx in (-1, 1):
        d.rounded_rectangle([mm(cx + sx * 5.6 - 1.9), mm(116.0), mm(cx + sx * 5.6 + 1.9), mm(119.6)], radius=mm(0.9),
                            fill='#fbeee6')
    return im.resize((W // ss, H // ss), Image.LANCZOS)


# ---------------------------------------------------------------- geometry kit
def sweep(pts, radii, up, ring=20, sub=10, flat=0.9, round_tip=True, round_base=True):
    """A smooth tapering tube through `pts` (a finger, a thumb, a sleeve...)."""
    pts = [Vector(p) for p in pts]
    n = len(pts)

    def cr(p0, p1, p2, p3, t):
        t2, t3 = t * t, t * t * t
        return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
                      + (-p0 + 3 * p1 - 3 * p2 + p3) * t3)

    path, rad = [], []
    for i in range(n - 1):
        p0, p1, p2, p3 = pts[max(i - 1, 0)], pts[i], pts[i + 1], pts[min(i + 2, n - 1)]
        r0, r1, r2, r3 = radii[max(i - 1, 0)], radii[i], radii[i + 1], radii[min(i + 2, n - 1)]
        for s in range(sub):
            t = s / sub
            path.append(cr(p0, p1, p2, p3, t))
            rad.append(cr(r0, r1, r2, r3, t))
    path.append(pts[-1])
    rad.append(radii[-1])

    tangents = []
    for i in range(len(path)):
        a, b = path[max(i - 1, 0)], path[min(i + 1, len(path) - 1)]
        tangents.append((b - a).normalized())

    def cap(centre, tangent, radius, steps=7, outward=1):
        out = []
        for kk in range(1, steps + 1):
            a = (kk / steps) * math.pi / 2
            out.append((centre + tangent * outward * radius * math.sin(a), radius * math.cos(a)))
        return out

    stations = []
    if round_base:
        stations += [(c, r, tangents[0]) for c, r in reversed(cap(path[0], tangents[0], rad[0], outward=-1))]
    stations += [(p, r, t) for p, r, t in zip(path, rad, tangents)]
    if round_tip:
        stations += [(c, r, tangents[-1]) for c, r in cap(path[-1], tangents[-1], rad[-1])]

    bm = bmesh.new()
    normal = Vector(up)
    rings = []
    prev_t = None
    for centre, radius, tangent in stations:
        if prev_t is not None:                           # carry the frame along the path
            axis = prev_t.cross(tangent)
            if axis.length > 1e-8:
                normal = Matrix.Rotation(prev_t.angle(tangent), 3, axis.normalized()) @ normal
        normal = (normal - tangent * normal.dot(tangent)).normalized()
        side = tangent.cross(normal).normalized()
        prev_t = tangent
        radius = max(radius, 1e-5)
        rings.append([bm.verts.new(centre + side * math.cos(2 * math.pi * j / ring) * radius
                                   + normal * math.sin(2 * math.pi * j / ring) * radius * flat)
                      for j in range(ring)])
    for a, b in zip(rings, rings[1:]):
        for j in range(ring):
            bm.faces.new((a[j], a[(j + 1) % ring], b[(j + 1) % ring], b[j]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    return bm


def prism(outline, z0, z1, name, bevel=0.0, bevel_segs=3):
    """Extrude a flat outline (list of (x, y)) from z0 to z1, optionally rounding the top rim."""
    bm = bmesh.new()
    n = len(outline)
    layers = [(z0, 0.0)]
    if bevel > 0:
        for i in range(bevel_segs + 1):
            a = (i / bevel_segs) * math.pi / 2
            layers.append((z1 - bevel + bevel * math.sin(a), bevel * (1 - math.cos(a))))
    else:
        layers.append((z1, 0.0))
    cx = sum(p[0] for p in outline) / n
    cy = sum(p[1] for p in outline) / n
    rings = []
    for z, inset in layers:
        ring = []
        for (x, y) in outline:
            v = Vector((x - cx, y - cy))
            ln = v.length
            if ln > 1e-9 and inset:
                v = v * max(0.0, (ln - inset) / ln)
            ring.append(bm.verts.new((cx + v.x, cy + v.y, z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for j in range(n):
            bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    ob = new_object(name, bm, smooth=False)
    return ob


def rounded_rect(w, d, r, segs=10):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90),
                       (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for i in range(segs + 1):
            a = R(a0 + 90 * i / segs)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


# ---------------------------------------------------------------- hands
def turn(yaw, pitch, roll):
    return Matrix.Rotation(R(yaw), 4, 'Z') @ Matrix.Rotation(R(pitch), 4, 'Y') @ Matrix.Rotation(R(roll), 4, 'X')


def load_hand(name, pose, skin, sleeve_mat, side=1, sleeve_len=0.46):
    """A posed hand from tools/art/assets (see make_hands.py), in hand space: wrist at the origin,
    x towards the knuckles, y towards the thumb, z out of the back of the hand.
    side=-1 mirrors the right hand into a left hand."""
    with open(os.path.join(ASSETS, f'hand_{pose}.json')) as fh:
        doc = json.load(fh)
    flip = np.array((1.0, side, 1.0))
    doc['verts'] = (np.array(doc['verts']) * flip).tolist()
    doc['joints'] = {k: (np.array(v) * flip).tolist() for k, v in doc['joints'].items()}
    if 'pencil' in doc:
        doc['pencil'] = {k: (np.array(v) * flip).tolist() for k, v in doc['pencil'].items()}
    faces = doc['faces'] if side == 1 else [f[::-1] for f in doc['faces']]
    elbow = Vector(doc['joints']['lowerarm01'][0])
    along = elbow.normalized()
    keep = [i for i, v in enumerate(doc['verts']) if Vector(v).dot(along) < 0.058]   # the rest hides in the sleeve
    remap = {g: l for l, g in enumerate(keep)}
    faces = [[remap[i] for i in f] for f in faces if all(i in remap for i in f)]
    nails = {remap[int(i)]: w for i, w in doc.get('nails', {}).items() if int(i) in remap}

    root = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(root)
    me = bpy.data.meshes.new(name + '.skin')
    me.from_pydata([doc['verts'][i] for i in keep], [], faces)
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    tint = me.color_attributes.new('nail', 'FLOAT_COLOR', 'POINT')      # read by the skin material
    weights = np.zeros((len(me.vertices), 4), np.float32)               # a new attribute starts out white
    weights[:, 3] = 1.0
    for i, w in nails.items():
        weights[i, :3] = w
    tint.data.foreach_set('color', weights.ravel())
    me.materials.append(skin)
    hand = bpy.data.objects.new(name + '.skin', me)
    bpy.context.scene.collection.objects.link(hand)
    sub = hand.modifiers.new('smooth', 'SUBSURF')
    sub.levels = sub.render_levels = 2
    register(hand, 'skin', group=name)
    hand.parent = root

    # a loose sleeve around the forearm
    up = Vector((0, 0, 1))
    side_v = along.cross(up).normalized()

    def station(dist, radius, wobble=0.0):
        return Vector(along * dist + side_v * wobble + up * (0.004 + wobble * 0.5)), radius

    # the cloth gathers into a few soft folds on its way to the elbow
    stops = [station(0.024, 0.0290), station(0.021, 0.0352), station(0.028, 0.0370)]
    folds = ((0.054, 0.0402, 0.0018), (0.068, 0.0378, -0.0010), (0.090, 0.0428, -0.0022), (0.106, 0.0400, 0.0006),
             (0.134, 0.0458, 0.0020), (0.152, 0.0430, -0.0008), (0.186, 0.0490, -0.0018), (0.208, 0.0466, 0.0010),
             (0.250, 0.0520, 0.0014), (0.300, 0.0530, 0.0))
    stops += [station(*f) for f in folds] + [station(sleeve_len, 0.0570)]
    bm = sweep([p for p, _ in stops], [r for _, r in stops], up, ring=36, sub=6, flat=0.80,
               round_tip=False, round_base=False)
    sl = new_object(name + '.sleeve', bm, sleeve_mat)
    register(sl, 'cloth', group=name + '.sleeve')
    sl.parent = root
    cuff = [station(0.010, 0.0280), station(0.0065, 0.0352), station(0.013, 0.0374), station(0.027, 0.0386),
            station(0.041, 0.0390), station(0.044, 0.0368)]
    bm = sweep([p for p, _ in cuff], [r for _, r in cuff], up, ring=32, sub=6, flat=0.80,
               round_tip=False, round_base=False)
    cf = new_object(name + '.cuff', bm, sleeve_mat)
    register(cf, 'cloth', group=name + '.cuff')
    cf.parent = root
    return root, doc


def settle_grip(doc, arm_from, elbow_height=0.05, lean=30.0):
    """Turn the pencil-holding hand so that the pencil leans at about `lean` degrees with its point
    on the desk, the hand rests on (or hovers just above) the desk without sinking into it, and the
    forearm reaches in from the compass direction `arm_from` (degrees, 0 = from the right, 90 =
    from the far side). Returns the rotation."""
    v = np.array(doc['verts'])
    v = v[v[:, 0] > 0.0]                                    # the hand without the forearm
    tip, elbow = np.array(doc['pencil']['tip']), np.array(doc['joints']['lowerarm01'][0])
    axis = Vector(doc['pencil']['dir']).normalized()
    best = (1e18, None)
    for elev in np.arange(18.0, 70.0, 1.0):
        up_axis = Vector((math.cos(R(elev)), 0.0, math.sin(R(elev))))
        base = axis.rotation_difference(up_axis).to_matrix()
        for spin in np.arange(0.0, 360.0, 1.0):
            m = Matrix.Rotation(R(spin), 3, up_axis) @ base
            z = np.array(m)[2]
            gap, rise = (v @ z).min() - z @ tip, z @ elbow - z @ tip
            err = (max(0.0, -gap) / 0.0008) ** 2 + (max(0.0, gap - 0.004) / 0.006) ** 2 \
                + ((rise - elbow_height) / 0.015) ** 2 + ((elev - lean) / 6.0) ** 2
            if err < best[0]:
                best = (err, m)
    m = best[1]
    e = m @ Vector(elbow)
    yaw = R(arm_from) - math.atan2(e.y, e.x)
    return Matrix.Rotation(yaw, 4, 'Z') @ m.to_4x4()


def settle_rest(doc, yaw, roll=0.0):
    """Turn the resting hand so that fingertips and heel of the hand touch the desk; returns
    (rotation, height of the wrist above the desk)."""
    v = np.array(doc['verts'])
    front, heel = v[v[:, 0] > 0.11], v[(v[:, 0] > 0.0) & (v[:, 0] < 0.045)]
    best = (1e18, None, 0.0)
    for pitch in np.arange(-30.0, 30.0, 0.25):
        m = turn(yaw, pitch, roll)
        z = np.array(m.to_3x3())[2]
        err = abs((front @ z).min() - (heel @ z).min())
        if err < best[0]:
            best = (err, m, -min((front @ z).min(), (heel @ z).min()))
    return best[1], best[2]


# ---------------------------------------------------------------- props
def build_pencil(body, wood, lead):
    """Pencil lying along +x with its point at the origin."""
    root = bpy.data.objects.new('pencil', None)
    bpy.context.scene.collection.objects.link(root)
    r = 0.0037
    spec = [  # (x0, x1, r0, r1, material, cls, sides)
        (0.0000, 0.0045, 0.0003, 0.0011, lead, 'pencil_lead', 12),
        (0.0045, 0.0190, 0.0011, r, wood, 'pencil_wood', 6),
        (0.0190, 0.1640, r, r, body, 'pencil', 6),
        (0.1640, 0.1650, r, r, wood, 'pencil_wood', 6),          # the cut end
    ]
    for i, (x0, x1, r0, r1, mat, cls, sides) in enumerate(spec):
        bm = bmesh.new()
        a = [bm.verts.new((x0, r0 * math.cos(2 * math.pi * j / sides), r0 * math.sin(2 * math.pi * j / sides)))
             for j in range(sides)]
        b = [bm.verts.new((x1, r1 * math.cos(2 * math.pi * j / sides), r1 * math.sin(2 * math.pi * j / sides)))
             for j in range(sides)]
        for j in range(sides):
            bm.faces.new((a[j], a[(j + 1) % sides], b[(j + 1) % sides], b[j]))
        bm.faces.new(a)
        bm.faces.new(b)
        ob = new_object(f'pencil.{i}', bm, mat, smooth=sides > 6)
        register(ob, cls, group='pencil')
        ob.parent = root
    return root


def build_paper(image):
    """A4 sheet, landscape, with one corner lifting slightly off the desk."""
    w, d, nx, ny = 0.297, 0.210, 60, 42
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('uv')
    grid = [[None] * (ny + 1) for _ in range(nx + 1)]
    for i in range(nx + 1):
        for j in range(ny + 1):
            u, v = i / nx, j / ny
            lift = max(0.0, (u + (1 - v)) - 1.62) ** 2 * 0.085       # near-right corner curls up
            lift += max(0.0, ((1 - u) + v) - 1.80) ** 2 * 0.05       # far-left corner, a little
            grid[i][j] = bm.verts.new(((u - 0.5) * w, (v - 0.5) * d, 0.0004 + lift))
    for i in range(nx):
        for j in range(ny):
            f = bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
            for loop, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                loop[uv].uv = (a / nx, b / ny)
    return new_object('paper', bm, matte('paper', PAPER, image))


def build_phone(case_mat, screen_img):
    root = bpy.data.objects.new('phone', None)
    bpy.context.scene.collection.objects.link(root)
    body = prism(rounded_rect(0.0715, 0.1470, 0.0125, 12), 0.0, 0.0082, 'phone.body', bevel=0.0022)
    body.data.materials.append(case_mat)
    for p in body.data.polygons:
        p.use_smooth = True
    register(body, 'phone_body', group='phone')
    body.parent = root
    # screen: a flat panel just above the body, mapped to the call picture
    outline = rounded_rect(0.0640, 0.1380, 0.0092, 12)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('uv')
    verts = [bm.verts.new((x, y, 0.00835)) for x, y in outline]
    f = bm.faces.new(verts)
    for loop, (x, y) in zip(f.loops, outline):
        loop[uv].uv = (x / 0.0640 + 0.5, y / 0.1380 + 0.5)
    screen = new_object('phone.screen', bm, matte('phone_screen', '#dcebe3', screen_img), smooth=False)
    register(screen, 'phone_screen', group='phone')
    screen.parent = root
    return root


# ---------------------------------------------------------------- scene
def build(variant):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    # desk
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=2.0)
    desk_mat = matte('desk', '#e5cca4')
    desk = new_object('desk', bm, desk_mat, smooth=False)
    register(desk, 'desk')

    paper = build_paper(pil_to_image('form', form_texture()))
    register(paper, 'paper')
    paper_m = Matrix.Translation((-0.030, 0.006, 0)) @ Matrix.Rotation(R(3.5), 4, 'Z')
    paper.matrix_world = paper_m

    def on_paper(x_mm, y_mm):
        """Form coordinates in millimetres (origin top-left) -> a point on the desk."""
        return paper_m @ Vector(((x_mm - 148.5) / 1000, (105 - y_mm) / 1000, 0.0006))

    skin = skin_material('skin', '#ecc8ab', '#f6ddd0')
    blue = matte('sleeve_blue', '#6a82ab')
    green = matte('sleeve_green', '#8b9a6b')

    # the reader's left hand, resting on the near corner of the form
    you, doc = load_hand('you', 'rest', skin, green, side=-1)
    rot, lift = settle_rest(doc, yaw=46, roll=-6)
    you.matrix_world = Matrix.Translation((-0.222, -0.214, lift + 0.0008)) @ rot

    if variant == 'face':
        # the colleague's right hand, reaching across from the far side of the desk; the pencil is
        # held like a pointer, low and well back from its point
        hand, doc = load_hand('colleague', 'grip', skin, blue, side=1)
        pencil = build_pencil(matte('pencil', '#2f5a4c'), matte('pencil_wood', '#e6c9a0'), matte('lead', '#4a4744'))
        tip, axis = Vector(doc['pencil']['tip']), Vector(doc['pencil']['dir']).normalized()
        other = Vector((0, 0, 1)).cross(axis).normalized()
        pencil_local = Matrix.Translation(tip) @ Matrix((axis, other, axis.cross(other))).transposed().to_4x4()
        rot = settle_grip(doc, arm_from=104)
        target = on_paper(181, 78)                           # the date field in the table
        hand.matrix_world = Matrix.Translation(target - rot @ tip) @ rot
        pencil.matrix_world = hand.matrix_world @ pencil_local
    else:
        phone = build_phone(matte('phone_case', '#3b4f49'), pil_to_image('call', phone_screen_texture()))
        phone.matrix_world = Matrix.Translation((0.141, -0.008, 0.0012)) @ Matrix.Rotation(R(-8), 4, 'Z')

    # light: a window up and to the left, plus soft sky
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.2
    sun.data.angle = R(6)
    sun.data.color = (1.0, 0.95, 0.86)
    scene.collection.objects.link(sun)
    travel = Vector(LIGHT).normalized()                       # the way the light falls
    sun.matrix_world = (-travel).to_track_quat('Z', 'Y').to_matrix().to_4x4()
    world = bpy.data.worlds.new('world')
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs['Color'].default_value = (0.82, 0.90, 1.0, 1.0)
    bg.inputs['Strength'].default_value = 0.85
    scene.world = world

    # camera: the reader's eye, above the near edge of the desk
    cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.lens = 66
    cam.data.sensor_width = 36
    eye, look = Vector((-0.022, -0.545, 0.640)), Vector((-0.022, -0.022, 0.0))
    cam.matrix_world = Matrix.Translation(eye) @ (look - eye).to_track_quat('-Z', 'Y').to_matrix().to_4x4()
    return scene


def render(scene, out, variant, width, height, samples):
    os.makedirs(out, exist_ok=True)
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = True
    scene.cycles.seed = 7
    scene.cycles.max_bounces = 4
    scene.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = width, height, 100
    scene.render.film_transparent = False
    vl = scene.view_layers[0]
    for name in ('use_pass_diffuse_color', 'use_pass_diffuse_direct', 'use_pass_diffuse_indirect',
                 'use_pass_object_index', 'use_pass_normal', 'use_pass_z', 'use_pass_ambient_occlusion',
                 'use_pass_position'):
        setattr(vl, name, True)
    settings = scene.render.image_settings
    if hasattr(settings, 'media_type'):
        settings.media_type = 'MULTI_LAYER_IMAGE'
    settings.file_format = 'OPEN_EXR_MULTILAYER'
    settings.color_depth = '32'
    settings.exr_codec = 'ZIP'
    scene.render.filepath = os.path.join(out, f'{variant}.exr')
    bpy.ops.render.render(write_still=True)
    with open(os.path.join(out, f'{variant}.json'), 'w') as fh:
        json.dump({'objects': REGISTRY, 'width': width, 'height': height}, fh, indent=1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--variant', choices=('face', 'phone'), required=True)
    ap.add_argument('--width', type=int, default=1200)
    ap.add_argument('--aspect', default='5:4')
    ap.add_argument('--samples', type=int, default=48)
    ap.add_argument('--out', default='build/art')
    args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else None)
    aw, ah = (int(v) for v in args.aspect.split(':'))
    scene = build(args.variant)
    render(scene, args.out, args.variant, args.width, round(args.width * ah / aw), args.samples)


if __name__ == '__main__':
    main()
