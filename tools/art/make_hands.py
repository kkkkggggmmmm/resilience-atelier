# SPDX-License-Identifier: GPL-3.0-or-later
"""Pose the hand of the MakeHuman base mesh and save it for scene.py.

The hands in the illustrations start from the MakeHuman "hm08" base mesh and its default
skeleton. Both are CC0 data files that ship inside the MPFB extension for Blender
(https://extensions.blender.org/add-ons/mpfb/ -- files data/3dobjs/base.obj,
data/rigs/standard/rig.default.json and weights.default.json). Only those data files are
read; no MPFB program code is run. This script keeps the right forearm and hand, bends the
fingers into the two poses the scene needs and writes small JSON files to tools/art/assets/.

    python tools/art/make_hands.py /path/to/extracted/mpfb/data

You only need to run it again to change a pose; the JSON files are committed.
"""
import collections
import json
import math
import os
import sys

import bpy
from mathutils import Euler, Matrix, Vector

SCALE = 0.1          # the base mesh is in decimetres
ARM = ('lowerarm01.R', 'lowerarm02.R', 'wrist.R', 'metacarpal1.R', 'metacarpal2.R', 'metacarpal3.R',
       'metacarpal4.R') + tuple(f'finger{f}-{j}.R' for f in range(1, 6) for j in range(1, 4))

# Bone-local rotations in degrees (x bends a finger towards the palm, z moves it sideways).
# finger1 is the thumb, finger2 the index finger ... finger5 the little finger.
POSES = {
    # holding a pencil between thumb, index and middle finger; thumb, middle finger and the line
    # of the pencil were fitted numerically so that three finger pads touch the pencil and it
    # rests on the web of the thumb without cutting into the hand
    'grip': {
        'finger2-1.R': (40, 0, 4), 'finger2-2.R': (45, 0, 0), 'finger2-3.R': (12, 0, 0),
        'finger3-1.R': (37.6, 0, -22.3), 'finger3-2.R': (68.5, 0, 0), 'finger3-3.R': (2, 0, 0),
        'finger4-1.R': (60, 0, -16), 'finger4-2.R': (75, 0, 0), 'finger4-3.R': (35, 0, 0),
        'finger5-1.R': (65, 0, -12), 'finger5-2.R': (80, 0, 0), 'finger5-3.R': (35, 0, 0),
        'finger1-1.R': (23.1, 1.1, -4.8), 'finger1-2.R': (14.8, 0, 0), 'finger1-3.R': (12, 0, 0),
    },
    # lying relaxed on the desk
    'rest': {
        'finger2-1.R': (9, 0, 7), 'finger2-2.R': (16, 0, 0), 'finger2-3.R': (8, 0, 0),
        'finger3-1.R': (10, 0, -7), 'finger3-2.R': (19, 0, 0), 'finger3-3.R': (9, 0, 0),
        'finger4-1.R': (12, 0, -14), 'finger4-2.R': (22, 0, 0), 'finger4-3.R': (10, 0, 0),
        'finger5-1.R': (15, 0, -15), 'finger5-2.R': (24, 0, 0), 'finger5-3.R': (12, 0, 0),
        'finger1-1.R': (22, 0, 2), 'finger1-2.R': (8, 0, 0), 'finger1-3.R': (12, 0, 0),
    },
}
# Where the pencil sits in the gripping hand (hand space, metres): its point and its direction.
# The point reaches 7.5 cm beyond the fingers -- the hand holds the pencil to point with, not to write.
PENCIL = {'tip': (0.12357, -0.04193, -0.10318), 'dir': (-0.3435, 0.5980, 0.7242)}


def conv(v):
    """MakeHuman axes (y up) -> Blender axes (z up), decimetres -> metres."""
    return Vector((v[0], -v[2], v[1])) * SCALE


def read_obj(path):
    verts, faces, groups, cur = [], [], collections.defaultdict(set), None
    with open(path) as fh:
        for line in fh:
            if line.startswith('v '):
                verts.append(conv([float(t) for t in line.split()[1:4]]))
            elif line.startswith('g '):
                cur = line.split()[1]
            elif line.startswith('f '):
                idx = [int(t.split('/')[0]) - 1 for t in line.split()[1:]]
                groups[cur].update(idx)
                if cur == 'body':
                    faces.append(idx)
    return verts, faces, groups


def build(data):
    """Right forearm and hand as a mesh bound to its bones."""
    verts, faces, groups = read_obj(os.path.join(data, '3dobjs', 'base.obj'))
    with open(os.path.join(data, 'rigs', 'standard', 'rig.default.json')) as fh:
        rig = json.load(fh)
    with open(os.path.join(data, 'rigs', 'standard', 'weights.default.json')) as fh:
        weights = json.load(fh)['weights']

    def joint(spec):
        if spec['strategy'] == 'CUBE':
            ids = groups[spec['cube_name']]
        elif spec['strategy'] == 'VERTEX':
            ids = [spec['vertex_index']]
        else:
            ids = spec['vertex_indices']
        return sum((verts[i] for i in ids), Vector()) / len(ids)

    moved = {i for b in ARM for i, w in weights[b] if w > 0}
    sub_faces = [f for f in faces if all(i in moved for i in f)]
    used = sorted({i for f in sub_faces for i in f})
    remap = {g: l for l, g in enumerate(used)}
    me = bpy.data.meshes.new('arm')
    me.from_pydata([verts[i] for i in used], [], [[remap[i] for i in f] for f in sub_faces])
    me.update()
    ob = bpy.data.objects.new('arm', me)
    bpy.context.scene.collection.objects.link(ob)
    for b in ARM:
        vg = ob.vertex_groups.new(name=b)
        for i, w in weights[b]:
            if i in remap:
                vg.add([remap[i]], w, 'REPLACE')

    arm = bpy.data.armatures.new('rig')
    rig_ob = bpy.data.objects.new('rig', arm)
    bpy.context.scene.collection.objects.link(rig_ob)
    bpy.context.view_layer.objects.active = rig_ob
    bpy.ops.object.mode_set(mode='EDIT')
    for b in ARM:
        eb = arm.edit_bones.new(b)
        eb.head, eb.tail, eb.roll = joint(rig[b]['head']), joint(rig[b]['tail']), rig[b]['roll']
    for b in ARM:
        if rig[b]['parent'] in ARM:
            arm.edit_bones[b].parent = arm.edit_bones[rig[b]['parent']]
    bpy.ops.object.mode_set(mode='OBJECT')
    ob.modifiers.new('rig', 'ARMATURE').object = rig_ob
    return ob, rig_ob


def set_pose(rig_ob, pose):
    for pb in rig_ob.pose.bones:
        pb.rotation_mode = 'XYZ'
        pb.rotation_euler = Euler([math.radians(a) for a in pose.get(pb.name, (0, 0, 0))], 'XYZ')
    bpy.context.view_layer.update()


def hand_space(rig_ob):
    """Wrist at the origin, x towards the middle knuckle, y towards the thumb, z out of the back of the hand."""
    bones = rig_ob.data.bones
    o = bones['wrist.R'].head_local.copy()
    x = (bones['finger3-1.R'].head_local - o).normalized()
    y = bones['finger2-1.R'].head_local - bones['finger5-1.R'].head_local
    y = (y - x * y.dot(x)).normalized()
    m = Matrix((x, y, x.cross(y).normalized())).transposed().to_4x4()
    m.translation = o
    return m


def nail_weights(ob, me, rig_ob):
    """How much each vertex belongs to a fingernail (0..1): an oval on the back of each fingertip.
    The base mesh has no separate nail material, so the nails are marked here and painted lighter."""
    out = {}
    for f in range(1, 6):
        bone = f'finger{f}-3.R'
        pb = rig_ob.pose.bones[bone]
        head, axis = pb.head.copy(), pb.tail - pb.head
        length = axis.length
        axis.normalize()
        frame = pb.matrix.to_3x3()
        back, across = -frame.col[2].normalized(), frame.col[0].normalized()
        group = ob.vertex_groups[bone].index
        mine = [v.index for v in me.vertices if any(g.group == group and g.weight > 0.5 for g in v.groups)]
        half = max(abs((me.vertices[i].co - head).dot(across)) for i in mine)
        for i in mine:
            v = me.vertices[i]
            rel = v.co - head
            if rel.dot(back) <= 0 or v.normal.dot(back) < 0.25:
                continue
            oval = ((rel.dot(axis) / length - 0.74) / 0.34) ** 2 + (rel.dot(across) / half / 0.78) ** 2
            if oval < 1:
                out[i] = round(max(out.get(i, 0.0), 1 - oval), 3)
    return out


def export(ob, rig_ob, name, out_dir):
    inv = hand_space(rig_ob).inverted()
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = ev.to_mesh()
    nails = nail_weights(ev, me, rig_ob)
    doc = {
        'source': 'MakeHuman hm08 base mesh and default skeleton (CC0), posed by tools/art/make_hands.py',
        'pose': name,
        'verts': [[round(c, 5) for c in inv @ v.co] for v in me.vertices],
        'faces': [list(p.vertices) for p in me.polygons],
        'nails': {str(i): w for i, w in sorted(nails.items())},
        'joints': {pb.name[:-2]: [[round(c, 5) for c in inv @ pb.head], [round(c, 5) for c in inv @ pb.tail]]
                   for pb in rig_ob.pose.bones},
    }
    if name == 'grip':
        doc['pencil'] = PENCIL
    ev.to_mesh_clear()
    path = os.path.join(out_dir, f'hand_{name}.json')
    with open(path, 'w') as fh:
        json.dump(doc, fh, separators=(',', ':'))
    print('wrote', path, os.path.getsize(path), 'bytes')


def main():
    data = sys.argv[1]
    out_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets')
    os.makedirs(out_dir, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ob, rig_ob = build(data)
    for name, pose in POSES.items():
        set_pose(rig_ob, pose)
        export(ob, rig_ob, name, out_dir)


if __name__ == '__main__':
    main()
