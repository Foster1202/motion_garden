#!/usr/bin/env python3
"""Build rounded runtime rabbits from preserved GLBs without a Blender dependency."""
import copy
import bisect
import json
import math
from pathlib import Path
import struct

import build_carrot_rabbit_glb as glb

ROOT = Path(__file__).resolve().parents[2]
MODEL = ROOT / 'model/dist/rabbit3d'
SHOULDER_LIFT = .075
SHOULDER_INSET = .020


def add(a, b): return [x + y for x, y in zip(a, b)]
def sub(a, b): return [x - y for x, y in zip(a, b)]
def mul(a, k): return [x * k for x in a]
def dot(a, b): return sum(x * y for x, y in zip(a, b))
def unit(a): return mul(a, 1 / max(math.sqrt(dot(a, a)), 1e-12))
def cross(a, b): return [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]


def smooth(low, high, value):
    t = max(0., min(1., (value - low) / (high - low)))
    return t*t*(3-2*t)


class Builder:
    def __init__(self, source):
        self.document, binary, self.source_sha = glb.read_glb(source)
        self.binary = bytearray(binary)

    def attribute(self, values, kind, component=5126):
        document, binary = self.document, self.binary
        binary.extend(b'\0' * (-len(binary) % 4))
        fmt = '<' + glb.COMPONENTS[component] * glb.WIDTHS[kind]
        payload = b''.join(struct.pack(fmt, *value) for value in values)
        document['bufferViews'].append({'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(payload)})
        binary.extend(payload)
        item = {'bufferView': len(document['bufferViews']) - 1, 'componentType': component,
                'count': len(values), 'type': kind}
        if kind == 'VEC3':
            item.update(min=[min(p[a] for p in values) for a in range(3)],
                        max=[max(p[a] for p in values) for a in range(3)])
        document['accessors'].append(item)
        return len(document['accessors']) - 1

    def surface(self, positions, triangles):
        normals = [[0., 0., 0.] for _ in positions]
        for a, b, c in triangles:
            n = cross(sub(positions[b], positions[a]), sub(positions[c], positions[a]))
            for i in (a, b, c): normals[i] = add(normals[i], n)
        # glTF duplicates vertices at UV seams; share their smooth surface normals.
        sums = {}
        keys = [tuple(round(v, 6) for v in p) for p in positions]
        for key, normal in zip(keys, normals): sums[key] = add(sums.get(key, [0., 0., 0.]), normal)
        return {'POSITION': self.attribute(positions, 'VEC3'),
                'NORMAL': self.attribute([unit(sums[key]) for key in keys], 'VEC3')}

    def save(self, path):
        d, binary = self.document, self.binary
        d['buffers'][0]['byteLength'] = len(binary)
        chunk = json.dumps(d, separators=(',', ':'), ensure_ascii=False).encode()
        chunk += b' ' * (-len(chunk) % 4)
        binary.extend(b'\0' * (-len(binary) % 4))
        result = (struct.pack('<4sII', b'glTF', 2, 28 + len(chunk) + len(binary))
                  + struct.pack('<I4s', len(chunk), b'JSON') + chunk
                  + struct.pack('<I4s', len(binary), b'BIN\0') + binary)
        path.write_bytes(result)
        return {'file': path.name, 'sha256': glb.sha(result), 'bytes': len(result), 'source_sha256': self.source_sha}


def round_arm(points, shoulder, hand, sign):
    axis = unit(sub(hand, shoulder))
    center = mul([sum(p[a] for p in points) for a in range(3)], 1 / len(points))
    q = [dot(sub(p, center), axis) for p in points]
    low, high = min(q), max(q)
    middle, half = (low + high) / 2, (high - low) / 2

    def shape(p):
        delta = sub(p, center)
        axial = dot(delta, axis)
        t = max(-1., min(1., (axial - middle) / half))
        radial = sub(delta, mul(axis, axial))
        # A soft capsule has fuller tips than the original narrow ellipsoid.
        old_radius = math.sqrt(max(0., 1-t*t))
        cap = max(0., (abs(t) - .48) / .52)
        new_radius = math.sqrt(max(0., 1-cap*cap))
        fullness = 1.20 * new_radius / max(old_radius, .02)
        out = add(add(center, mul(axis, axial)), mul(radial, fullness))
        proximal = 1 - smooth(-.35, .80, t)
        return add(out, [-sign * SHOULDER_INSET * proximal, SHOULDER_LIFT * proximal, 0.])
    return shape



def rounded_leg(builder, node_index, source, old_worlds):
    d = builder.document
    node = d['nodes'][node_index]
    primitive = d['meshes'][node['mesh']]['primitives'][0]
    original = source['meshes'][source['nodes'][node_index]['mesh']]['primitives'][0]
    attributes = original['attributes']
    old_points = [glb.point(old_worlds[node_index], p) for p in
                  glb.accessor(source, builder.binary, attributes['POSITION'])]
    old_joints = glb.accessor(source, builder.binary, attributes['JOINTS_0'])
    old_weights = glb.accessor(source, builder.binary, attributes['WEIGHTS_0'])
    # Retain the donor's vertical skin-weight profile on a smooth, convex paw surface.
    levels = {}
    for point, joints, weights in zip(old_points, old_joints, old_weights):
        key = round(point[1], 6)
        entry = levels.setdefault(key, [{}, 0])
        entry[1] += 1
        for joint, weight in zip(joints, weights):
            entry[0][joint] = entry[0].get(joint, 0.) + weight
    heights = sorted(levels)
    profiles = [{j: w/count for j,w in values.items()} for _, (values, count) in sorted(levels.items())]
    low, high = min(p[1] for p in old_points), max(p[1] for p in old_points)
    sign = 1 if node['name'].endswith('_L') else -1
    positions, joints, weights = [], [], []
    segments, rings = 32, 24
    for row in range(rings + 1):
        theta = math.pi * row / rings
        y = (low+high)/2 + (high-low)/2 * math.cos(theta)
        upper = min(len(heights)-1, max(1, bisect.bisect_left(heights, y)))
        lower = upper-1
        t = max(0., min(1., (y-heights[lower])/(heights[upper]-heights[lower])))
        values = {j: profiles[lower].get(j,0.)*(1-t)+profiles[upper].get(j,0.)*t
                  for j in profiles[lower].keys() | profiles[upper].keys()}
        strongest = sorted(values.items(), key=lambda pair: -pair[1])[:4]
        strongest += [(0, 0.)] * (4-len(strongest))
        total = sum(w for _,w in strongest)
        for col in range(segments):
            phi = math.tau * col / segments
            positions.append([sign*.265 + .255*math.sin(theta)*math.cos(phi), y,
                              .04 + .245*math.sin(theta)*math.sin(phi)])
            joints.append([j for j,_ in strongest])
            weights.append([w/total for _,w in strongest])
    triangles = []
    for row in range(rings):
        for col in range(segments):
            a, b = row*segments+col, row*segments+(col+1)%segments
            triangles.extend([(a,b,a+segments),(b,b+segments,a+segments)])
    primitive['attributes'] = builder.surface(positions, triangles)
    primitive['attributes'].update(JOINTS_0=builder.attribute(joints, 'VEC4', 5123),
                                   WEIGHTS_0=builder.attribute(weights, 'VEC4'))
    primitive['indices'] = builder.attribute([(i,) for tri in triangles for i in tri], 'SCALAR', 5125)


def connector(builder, body_index, worlds, sign, material):
    d = builder.document
    center = [sign * .415, 1.685, -.045]
    radii = [.205, .160, .135]
    positions = []
    segments, rings = 32, 20
    for row in range(rings + 1):
        theta = math.pi * row / rings
        for col in range(segments):
            phi = math.tau * col / segments
            p = [center[0]+radii[0]*math.sin(theta)*math.cos(phi),
                 center[1]+radii[1]*math.cos(theta), center[2]+radii[2]*math.sin(theta)*math.sin(phi)]
            positions.append(p)
    triangles = []
    for row in range(rings):
        for col in range(segments):
            a, b = row*segments+col, row*segments+(col+1)%segments
            triangles.extend([(a, b, a+segments), (b, b+segments, a+segments)])
    primitive = {'attributes': builder.surface(positions, triangles), 'material': material,
                 'indices': builder.attribute(triangles, 'VEC3', 5125)}
    # Index accessors contain scalar indices, including for generated triangles.
    index = d['accessors'][primitive['indices']]
    index.update(type='SCALAR', count=len(triangles)*3)
    index.pop('min', None); index.pop('max', None)
    d['meshes'].append({'name': 'Rounded_Shoulder_Surface', 'primitives': [primitive]})
    node = {'name': f'Rabbit_Shoulder_{"L" if sign > 0 else "R"}', 'mesh': len(d['meshes'])-1,
            'matrix': glb.to_column(glb.inverse(worlds[body_index])),
            'extras': {'purpose': 'Rounded body-side shoulder joint overlapping the moving arm root'}}
    d['nodes'].append(node)
    d['nodes'][body_index].setdefault('children', []).append(len(d['nodes'])-1)


def build(source, output, berry=False):
    assert source.resolve() != output.resolve()
    builder = Builder(source)
    d = builder.document
    old = copy.deepcopy(d)
    old_worlds = glb.world_matrices(old)
    named = glb.names(d)
    parents = {child: i for i, node in enumerate(d['nodes']) for child in node.get('children', [])}
    desired = copy.deepcopy(old_worlds)
    for side, sign in [('L', 1), ('R', -1)]:
        index = named[f'upper_arm.{side}']
        desired[index][0][3] -= sign * SHOULDER_INSET
        desired[index][1][3] += SHOULDER_LIFT
    # Berry's old crown sits .18 lower than the other runtime rabbit.
    head_lift = .18 if berry else 0.
    for name in ['head', 'ear.L', 'ear.R']:
        desired[named[name]][1][3] += head_lift
    for i, node in enumerate(d['nodes']):
        if i not in parents: continue
        # Rebuild every local transform so untouched descendant joints retain their world Rest.
        matrix = glb.multiply(glb.inverse(desired[parents[i]]), desired[i])
        for key in glb.TRANSFORMS: node.pop(key, None)
        node['matrix'] = glb.to_column(matrix)
    worlds = glb.world_matrices(d)
    arm_shapes = {}
    deformed_arms = {}
    for side, sign in [('L', 1), ('R', -1)]:
        i = named[f'Rabbit_Arm_{side}']
        primitive = old['meshes'][old['nodes'][i]['mesh']]['primitives'][0]
        points = [glb.point(old_worlds[i], p) for p in glb.accessor(old, builder.binary, primitive['attributes']['POSITION'])]
        arm_shapes[side] = round_arm(points, glb.point(old_worlds[named[f'upper_arm.{side}']], [0,0,0]),
                                     glb.point(old_worlds[named[f'hand.{side}']], [0,0,0]), sign)
    head_center = (1.6259 + 2.8896) / 2 if berry else (1.8059 + 3.0696) / 2
    for i, node in enumerate(d['nodes']):
        if 'mesh' not in node: continue
        name = node.get('name', '')
        if name.startswith('Rabbit_Leg_'): continue
        for primitive in d['meshes'][node['mesh']]['primitives']:
            attrs = primitive['attributes']
            points = [glb.point(old_worlds[i], p) for p in glb.accessor(old, builder.binary, attrs['POSITION'])]
            new_points = []
            for p in points:
                q = p[:]
                if name.startswith('Rabbit_Arm_'):
                    q = arm_shapes[name[-1]](p)
                elif name == 'Rabbit_Body':
                    q[0] *= 1.20
                    q[1] -= .12 * (1 - smooth(.60, 1.20, p[1]))
                    q[2] = -.025 + (p[2] + .025) * 1.08
                elif name not in ('Rabbit_Tail',):
                    q = [p[0] * .99, head_center + (p[1]-head_center) * 1.065 + head_lift,
                         .014 + (p[2]-.014) * 1.09]
                    if name.startswith(('Rabbit_Ear_', 'Rabbit_InnerEar_')):
                        sign = 1 if name.endswith('_L') else -1
                        ear_x = sign * .353
                        q[0] = ear_x + (q[0] - ear_x) * 1.32
                        q[2] = -.02 + (q[2]+.02) * 1.27
                new_points.append(q)
            if name.startswith('Rabbit_Arm_'): deformed_arms[name[-1]] = new_points
            local = [glb.point(glb.inverse(worlds[i]), p) for p in new_points]
            indices = [row[0] for row in glb.accessor(old, builder.binary, primitive['indices'])]
            triangles = [tuple(indices[j:j+3]) for j in range(0, len(indices), 3)]
            attrs.update(builder.surface(local, triangles))
    for skin, original in zip(d['skins'], old['skins']):
        old_binds = glb.accessor(old, builder.binary, original['inverseBindMatrices'])
        binds = [glb.to_column(glb.multiply(glb.multiply(glb.inverse(worlds[j]), old_worlds[j]), glb.from_column(b)))
                 for j, b in zip(skin['joints'], old_binds)]
        skin['inverseBindMatrices'] = builder.attribute(binds, 'MAT4')
    for side in ('L', 'R'):
        points = deformed_arms[side]
        # Measure the new distal quarter rather than keeping the donor's narrow-palm anchor.
        distal = sorted(points, key=lambda p: p[1])[:len(points)//4]
        low = [min(p[a] for p in distal) for a in range(3)]
        high = [max(p[a] for p in distal) for a in range(3)]
        palm = [(a+b)/2 for a,b in zip(low, high)]
        palm[0] = low[0]+(high[0]-low[0])*.15 if side == 'L' else high[0]-(high[0]-low[0])*.15
        palm[2] = high[2]-(high[2]-low[2])*.25
        extra = d['nodes'][named[f'hand.{side}']].setdefault('extras', {})
        extra.update(palm_offset=glb.point(glb.inverse(worlds[named[f'hand.{side}']]), palm),
                     palm_radius=math.dist(low, high)/2, palm_measurement_source='rounded distal surface bounds')
    for side in ('L', 'R'):
        rounded_leg(builder, named[f'Rabbit_Leg_{side}'], old, old_worlds)
    body_mesh = d['meshes'][d['nodes'][named['Rabbit_Body']]['mesh']]
    material = body_mesh['primitives'][0]['material']
    for sign in (1, -1): connector(builder, named['body'], worlds, sign, material)
    d['nodes'][named['Rabbit_Rig']].setdefault('extras', {}).update(
        visual_style='rounded-cover', visual_source_sha256=builder.source_sha,
        shoulder_lift=SHOULDER_LIFT, shoulder_inset=SHOULDER_INSET)
    d.setdefault('asset', {}).setdefault('extras', {})['derivative'] = 'Rounded cover-style rabbit; preserved rig API'
    report = builder.save(output)
    assert glb.sha(source.read_bytes()) == builder.source_sha
    return report


if __name__ == '__main__':
    reports = [build(MODEL/'rabbit_carrot.glb', MODEL/'rabbit_rounded.glb'),
               build(MODEL/'rabbit_realtime.glb', MODEL/'rabbit_berry_rounded.glb', berry=True)]
    (MODEL/'rabbit_rounded.report.json').write_text(json.dumps({'assets': reports}, indent=2)+'\n')
    print(json.dumps(reports, indent=2))
