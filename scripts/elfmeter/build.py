"""Baut Schütze oder Torwart: Körper + per Stoffsimulation gefallenes Trikot/Hose, Stutzen, Schuhe, Handschuhe, Haare.
   python build.py schuetze|torwart out.npz"""
import sys, math
import numpy as np, bpy, bmesh
from mathutils import Vector, kdtree, noise
from mathutils.bvhtree import BVHTree
from body import load_obj, shape, skeleton, NAMES
WHO, OUT = sys.argv[1], sys.argv[2]
KEEP = WHO == 'torwart'
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.gravity = (0, -9.81, 0)
V0, VT, F, G = load_obj()
face = [('chin/chin-prominent-incr', .3), ('head/head-square', .3)] if KEEP else [('head/head-oval', .4), ('nose/nose-scale-horiz-decr', .2)]
v = shape(V0, *((.72, .45) if KEEP else (.66, .12)), extra=face)
S = .1
JOINT, W, TAIL = skeleton(v)
v, JOINT = v * S, JOINT * S
TAIL = {k: t * S for k, t in TAIL.items()}
low = v[[i for k in G['body'] for i in F[k][0]]][:, 1].min()
I = NAMES.index
dom = W.argmax(1)

def mesh(name, faces, pos=None):
    pos = v if pos is None else pos
    ids = sorted({i for f in faces for i in f}); m = {a: b for b, a in enumerate(ids)}
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(pos[i]) for i in ids], [], [[m[i] for i in f] for f in faces]); me.update()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    return o, ids
def act(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def mod(o, kind, **kw):
    act(o); m = o.modifiers.new(kind, kind)
    for k, x in kw.items(): setattr(m, k, x)
    bpy.ops.object.modifier_apply(modifier=m.name)
def co(o):
    a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def setco(o, a): o.data.vertices.foreach_set('co', a.ravel()); o.data.update()
def normals(o):
    a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('normal', a); return a.reshape(-1, 3)

body = [F[k][0] for k in G['body']]
tights = [F[k][0] for k in G['helper-tights']]
bodyO, bodyIds = mesh('body', body)
bw = W[bodyIds]
kd = kdtree.KDTree(len(bodyIds))
for i, p in enumerate(v[bodyIds]): kd.insert(Vector(p), i)
kd.balance()
def weights(pos, k=6):
    """Gewichte vom nächsten Stück Haut"""
    out = np.zeros((len(pos), len(NAMES)))
    for i, p in enumerate(pos):
        for _, j, d in kd.find_n(Vector(p), k): out[i] += bw[j] / (d + .004)
    return out / out.sum(1, keepdims=True)

def along(p, a, b):
    d = JOINT[I(b)] - JOINT[I(a)]; return ((p - JOINT[I(a)]) @ d) / (d @ d)
mid = lambda f: v[f].mean(0)
side = lambda p: 'L' if p[0] > 0 else 'R'
ARM = {I(f'{n}{s}') for n in ('arm', 'fore', 'hand', 'thumb', 'fingA', 'fingB') for s in 'LR'}
LEG = {I(f'{n}{s}') for n in ('thigh', 'shin', 'foot', 'toe') for s in 'LR'}
neckY = JOINT[I('neck')][1]
waist, hem = JOINT[I('hips')][1] + .085, JOINT[I('hips')][1] - .035
def isarm(f): return sum(dom[i] in ARM for i in f) * 2 > len(f)
def isleg(f): return sum(dom[i] in LEG for i in f) * 2 > len(f)
def armpos(p): s = side(p); t = along(p, f'arm{s}', f'fore{s}'); return t if t < 1 else 1 + along(p, f'fore{s}', f'hand{s}')
def legpos(p): s = side(p); t = along(p, f'thigh{s}', f'shin{s}'); return t if t < 1 else 1 + along(p, f'shin{s}', f'foot{s}')
sleeve = 1.93 if KEEP else .66
def in_shirt(f):
    p = mid(f)
    if isarm(f): return armpos(p) < sleeve + .25
    return p[1] > hem - .07 and p[1] < neckY + .012 and not (abs(p[0]) < .068 and p[1] > neckY - .004 and p[2] < 9)
def in_shorts(f):
    p = mid(f)
    return not isarm(f) and p[1] < waist + .04 and (legpos(p) < .85 if p[1] < JOINT[I('thighL')][1] else True)

# ── Stoff ──
coll = bpy.data.objects.new('coll', bodyO.data.copy()); sc.collection.objects.link(coll)
act(coll); coll.modifiers.new('c', 'COLLISION'); coll.collision.thickness_outer = .004; coll.collision.cloth_friction = 12
def cut(o, pt, no, pick):
    """Saum: gerade abschneiden, was hinter der Ebene liegt"""
    bm = bmesh.new(); bm.from_mesh(o.data); vs = {x for x in bm.verts if pick(np.array(x.co))}
    fs = [f for f in bm.faces if all(x in vs for x in f.verts)]; es = {e for f in fs for e in f.edges}
    bmesh.ops.bisect_plane(bm, geom=list({x for f in fs for x in f.verts}) + list(es) + fs, plane_co=pt, plane_no=no, clear_outer=True, dist=1e-4)
    bm.to_mesh(o.data); bm.free(); o.data.update()
def limbcut(o, a, b, t, pick, up=False):
    for s in 'LR':
        A, B = JOINT[I(a + s)], JOINT[I(b + s)]
        cut(o, A + (B - A) * t, A - B if up else B - A, lambda p: side(p) == s and pick(p))
def cloth(name, faces, puff, pin, grow, frames, stiff, sub, trim):
    o, ids = mesh(name, faces)
    bm = bmesh.new(); bm.from_mesh(o.data)  # Mittelnaht ist im Grundmodell offen
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.002)
    mid = [x for x in bm.verts if abs(x.co.x) < .012 and x.is_boundary and hem - .05 < x.co.y < neckY - .03]
    bmesh.ops.remove_doubles(bm, verts=mid, dist=.02)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free(); trim(o)
    n = normals(o); p = co(o); setco(o, p + n * np.array([puff(q) for q in p])[:, None])
    mod(o, 'SUBSURF', levels=sub, render_levels=sub)
    p = co(o); g = o.vertex_groups.new(name='pin')
    for i, q in enumerate(p):
        w = pin(q)
        if w > 0: g.add([i], w, 'REPLACE')
    act(o); m = o.modifiers.new('cloth', 'CLOTH'); s = m.settings
    s.quality = 8; s.mass = .18; s.vertex_group_mass = 'pin'; s.pin_stiffness = 1
    s.tension_stiffness = s.compression_stiffness = stiff; s.shear_stiffness = stiff * .4; s.bending_stiffness = .25; s.shrink_min = -grow; s.air_damping = 2
    m.collision_settings.distance_min = .004; m.collision_settings.use_self_collision = True; m.collision_settings.self_distance_min = .003; m.collision_settings.collision_quality = 3
    m.point_cache.frame_end = frames
    for f in range(1, frames + 1): sc.frame_set(f)
    bpy.ops.object.modifier_apply(modifier=m.name); sc.frame_set(1)
    bm = bmesh.new(); bm.from_mesh(o.data)  # Säume glätten
    for _ in range(14):
        new = {x: sum((e.other_vert(x).co for e in x.link_edges if e.is_boundary), Vector()) / 2 for x in bm.verts if x.is_boundary}
        for x, c in new.items(): x.co = x.co.lerp(c, .5)
    for _ in range(3): bmesh.ops.smooth_vert(bm, verts=[x for x in bm.verts if not x.is_boundary and any(e.other_vert(x).is_boundary for e in x.link_edges)], factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.to_mesh(o.data); bm.free(); o.data.update()
    return o
def trim_shirt(o):
    cut(o, (0, hem, 0), (0, -1, 0), lambda p: abs(p[0]) < .3 and p[1] < hem + .1)
    if KEEP: limbcut(o, 'fore', 'hand', sleeve - 1, lambda p: abs(p[0]) > .3 and armpos(p) > 1.5)
    else: limbcut(o, 'arm', 'fore', sleeve, lambda p: abs(p[0]) > .22 and .3 < armpos(p) < 1.5)
def trim_shorts(o):
    cut(o, (0, waist, 0), (0, 1, 0), lambda p: p[1] > waist - .1); limbcut(o, 'thigh', 'shin', .66, lambda p: p[1] < waist - .2)
shirt = cloth('shirt', [f for f in tights if in_shirt(f)],
    lambda p: .012 + .016 * max(0, min(1, (neckY - .1 - p[1]) / .3)) + (.012 if abs(p[0]) > .2 else 0) * (1 if not KEEP or armpos(p) < 1 else max(.1, 1.9 - armpos(p))) - (.012 if KEEP and abs(p[0]) > .3 and armpos(p) > 1.75 else 0),
    lambda p: 1. if (p[1] > neckY - .03 and abs(p[0]) < .12) or (KEEP and abs(p[0]) > .3 and armpos(p) > sleeve - .07) else 0., .06 if not KEEP else .035, 42, 12, 1, trim_shirt)
coll2 = bpy.data.objects.new('coll2', shirt.data.copy())
shorts = cloth('shorts', [f for f in tights if in_shorts(f)],
    lambda p: .010 + .030 * max(0, min(1, (waist - .09 - p[1]) / .33)) * min(1, abs(p[0]) / .09),
    lambda p: 1. if p[1] > waist - .04 else 0., .015, 34, 14, 1, trim_shorts)
# Trikot hängt über dem Hosenbund
t = BVHTree.FromObject(shorts, bpy.context.evaluated_depsgraph_get()); p = co(shirt)
for i, q in enumerate(p):
    if q[1] < waist + .02:
        h = t.find_nearest(Vector(q))
        if h[0] and (Vector(q) - h[0]).dot(h[1]) < .008: p[i] = np.array(h[0] + h[1] * .008)
setco(shirt, p)

# ── Stutzen, Schuhe, Handschuhe, Haare ──
def shell(name, faces, off, sub=0, trim=None):
    o, _ = mesh(name, faces)
    if trim: trim(o)
    n = normals(o); p = co(o); setco(o, p + n * np.array([off(q) for q in p])[:, None])
    if sub: mod(o, 'SUBSURF', levels=sub, render_levels=sub)
    return o
socks = shell('socks', [f for f in body if isleg(f) and mid(f)[1] < JOINT[I('thighL')][1] and 1.02 < legpos(mid(f)) < 2.02], trim=lambda o: limbcut(o, 'shin', 'foot', .12, lambda p: legpos(p) < 1.4, True), off=
    lambda p: .0045 + .004 * math.exp(-((legpos(p) - 1.14) / .03) ** 2))
def blob(name, faces, grow, vox, smooth):
    o, _ = mesh(name, faces); p = co(o); setco(o, p + normals(o) * grow)
    act(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.fill_holes(sides=0); bpy.ops.object.mode_set(mode='OBJECT')
    mod(o, 'REMESH', mode='VOXEL', voxel_size=vox); mod(o, 'SMOOTH', factor=.5, iterations=smooth); return o
boots = blob('boots', [f for f in body if isleg(f) and mid(f)[1] < low + .2 and legpos(mid(f)) > 1.9 and mid(f)[1] < JOINT[I('footL')][1] + .012], .009, .007, 7)
p = co(boots); fl = low - .008
s = (p[:, 1] - fl) / .09; p[:, 1] = np.maximum(p[:, 1], fl); setco(boots, p)
gloves = None
if KEEP:
    gloves = blob('gloves', [f for f in body if isarm(f) and armpos(mid(f)) > 1.9], .0052, .0042, 2)
headc = JOINT[I('head')]
def hairline(p):
    d = p - headc - [0, .085, .015]; a = math.atan2(d[2], abs(d[0]))  # vorn = +z
    front = max(0, math.sin(a)); line = .002 + .062 * front ** 1.8 - .055 * max(0, -math.sin(a))
    if -.35 < math.sin(a) < .5: line = max(line, .035 - .05 * (math.sin(a) < .12))
    return d[1] - line
hair = shell('hair', [f for f in body if dom[f[0]] == I('head') and hairline(mid(f)) > -.004 and mid(f)[1] > headc[1] + .03], lambda p: .0005 + .008 * min(1, max(0, hairline(p) / .035)), 1)
p = co(hair); n = normals(hair)
setco(hair, p + n * np.array([.0045 * noise.noise(Vector((q[0] * 70, q[1] * 40, q[2] * 55))) * min(1, max(0, hairline(q) / .03)) for q in p])[:, None])
eyes, _ = mesh('eyes', [F[k][0] for g in ('helper-l-eye', 'helper-r-eye') for k in G[g]])

# sichtbare Haut: alles unter Stoff weg (mit etwas Reserve)
def covered(f):
    p = mid(f)
    if isarm(f): return armpos(p) < (9 if KEEP else sleeve - .14)
    if isleg(f) or p[1] < waist: lp = legpos(p); return p[1] > JOINT[I('thighL')][1] - .05 or lp < .55 or lp > 1.17
    return p[1] < neckY - .03
skin, _ = mesh('skin', [f for f in body if not covered(f)])

# ── Ausdünnen, Farbe, Schatten ──
LIMIT = dict(skin=7000, shirt=7600 if KEEP else 6600, shorts=4200, socks=1400, boots=2400, gloves=4600, hair=1500, eyes=280)
parts = dict(skin=skin, shirt=shirt, shorts=shorts, socks=socks, boots=boots, hair=hair, eyes=eyes)
if gloves: parts['gloves'] = gloves
for k, o in parts.items():
    mod(o, 'TRIANGULATE')
    n = len(o.data.polygons)
    if n > LIMIT[k]: mod(o, 'DECIMATE', ratio=LIMIT[k] / n)
    o.data.shade_smooth()
# Umgebungsschatten: Strahlen gegen alles zusammen
bm = bmesh.new()
for o in parts.values(): bm.from_mesh(o.data)
tree = BVHTree.FromBMesh(bm); rng = np.random.default_rng(1)
dirs = rng.normal(size=(56, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
res = {'scalp': np.array([hairline(q) for q in co(skin)]), 'joints': JOINT, 'low': low, 'tails': np.array([TAIL[k] for k in ('head', 'wrist.L', 'wrist.R')])}
for k, o in parts.items():
    p, n = co(o), normals(o); ao = np.zeros(len(p))
    for i in range(len(p)):
        a = Vector(p[i] + n[i] * .003); h = tot = 0
        for d in dirs:
            c = d @ n[i]; d = d if c > 0 else -d; c = abs(c); tot += c
            r = tree.ray_cast(a, Vector(d), .35)
            if r[0]: h += c * (1 - r[3] / .35) ** .6
        ao[i] = max(.3, 1 - .85 * h / max(tot, 1e-6))
    t = np.empty(len(o.data.polygons) * 3, int); o.data.polygons.foreach_get('vertices', t)
    res.update({f'{k}_p': p, f'{k}_n': n, f'{k}_t': t, f'{k}_ao': ao, f'{k}_w': weights(p)}); print(k, len(p), len(t) // 3, flush=True)
np.savez_compressed(OUT, **res)
