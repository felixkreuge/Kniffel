"""Fans für die Kurve: 16 Leute, je ruhig (oben) und jubelnd (unten), 8x4 Kacheln. python crowd.py s.npz out.png"""
import sys, math, random
import numpy as np, bpy
from mathutils import Vector
from body import NAMES
from mocap import fk, PAR, I
d = np.load(sys.argv[1]); J, low = d['joints'], float(d['low']); rnd = random.Random(5)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
def rot(ax, a):
    a = math.radians(a); c, s = math.cos(a), math.sin(a)
    return np.array({'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[ax])
def mat(col, r=.8):
    m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; b.inputs['Roughness'].default_value = r
    a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'c'; x = nt.nodes.new('ShaderNodeVectorMath'); x.operation = 'MULTIPLY'; x.inputs[1].default_value = col; nt.links.new(a.outputs[0], x.inputs[0]); nt.links.new(x.outputs[0], b.inputs['Base Color']); return m
lin = lambda h: tuple((int(h[i:i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5))
def obj(p, t, ao, col, at):
    me = bpy.data.meshes.new('o'); me.from_pydata(p.tolist(), [], t); me.shade_smooth()
    a = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.concatenate([ao, np.ones((len(ao), 1))], 1).ravel()); me.materials.append(mat(col))
    o = bpy.data.objects.new('o', me); sc.collection.objects.link(o); o.rotation_euler = (math.pi / 2, 0, 0); o.location = at
SH = ['#0b4ea2', '#0b4ea2', '#f2f5f9', '#123a78', '#1a1d24', '#0b4ea2', '#e9edf3', '#2b3340', '#0b4ea2', '#3f6fb3', '#f2f5f9', '#0d2c5c', '#5b6470', '#0b4ea2', '#d9dee6', '#16233d']
for k in range(32):
    who = k % 16; cheer = k >= 16; rnd.seed(who * 7 + 3); L = np.tile(np.eye(3), (1, len(NAMES), 1, 1))
    def s(n, *r):
        for a, g in r: L[0, I(n)] = L[0, I(n)] @ rot(a, g)
    yaw = rnd.uniform(-22, 22); s('hips', ('y', yaw)); s('head', ('y', -yaw * .5), ('z', rnd.uniform(-6, 6)))
    scarf = cheer and who % 4 == 1
    for sd, g in (('L', 1), ('R', -1)):
        s('thigh' + sd, ('z', g * -6))
        if not cheer:
            m = who % 4
            if m == 0: s('arm' + sd, ('z', g * -38)); s('fore' + sd, ('x', -12))
            elif m == 1: s('arm' + sd, ('z', g * -30), ('x', -25)); s('fore' + sd, ('y', g * -70), ('x', -60))
            elif m == 2: s('arm' + sd, ('z', g * -36), ('x', -38)); s('fore' + sd, ('y', g * -40), ('x', -70))
            else: s('arm' + sd, ('z', g * -40), ('x', 10)); s('fore' + sd, ('x', -40))
        else:
            one = who % 5 == 2 and g < 0
            s('clav' + sd, ('z', g * 14)); s('arm' + sd, ('z', g * (rnd.uniform(75, 105) if not one else -30)), ('x', rnd.uniform(-20, 5))); s('fore' + sd, ('z', g * (30 if scarf else rnd.uniform(0, 45))), ('x', -15))
    G, P = fk(np.array([J[0]]), L, J); T = P[0] - np.einsum('kij,kj->ki', G[0], J)
    at = ((k % 8) * 1.42, 0, -(k // 8) * 1.42)
    skin = rnd.choice(['#dca988', '#e2b596', '#c58d6a', '#8a5a3c', '#e6bda0']); hair = rnd.choice(['#2a1a10', '#171210', '#6b4526', '#8d8a86', '#b08a4e'])
    col = dict(skin=skin, shirt=SH[who], shorts=rnd.choice(['#1c2a44', '#23262d', '#35435e']), hair=hair if who % 3 else rnd.choice(['#0b4ea2', '#f2f5f9', '#1b2230']), socks='#1c2a44', boots='#222222', eyes='#eeeeee')
    for part, h in col.items():
        if part in ('socks', 'boots'): continue
        p, w = d[part + '_p'], d[part + '_w']; q = np.einsum('vk,kij,vj->vi', w, G[0], p) + w @ T
        ao = np.repeat(d[part + '_ao'][:, None], 3, 1)
        if part == 'shirt' and who in (2, 5, 9): ao *= np.where((np.floor(p[:, [0]] * 13) % 2) > 0, 1, np.array([[.12, .3, .62]]) if who == 2 else np.array([[3, 2.4, 1.6]]))
        if part == 'hair' and who % 3 == 0: q += d['hair_n'] * .012
        t = d[part + '_t'].reshape(-1, 3); t = t[p[t][:, :, 1].min(1) > -.05]
        obj(q, t.tolist(), ao, lin(h), at)
    # Schal: überm Kopf gespannt oder um den Hals
    if scarf or who % 2 == 0:
        if scarf: a, b = P[0][I('fingAL')], P[0][I('fingAR')]; pts = [a * (1 - t) + b * t + np.array([0, -.10 * math.sin(t * math.pi), .05]) for t in np.linspace(-.12, 1.12, 24)]; hh = .09
        else: c = P[0][I('neck')]; pts = [c + np.array([math.sin(t) * .105, .012 + .02 * math.cos(t), math.cos(t) * .10]) for t in np.linspace(0, 2 * math.pi, 24)]; hh = .045
        vs = np.array([q + [0, e * hh, 0] for q in pts for e in (-1, 1)]); cc = np.array([[.05, .25, .7] if (i // 3) % 2 else [1, 1, 1] for i in range(24) for _ in (0, 1)], float)
        obj(vs, [(i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2) for i in range(23)], cc, (.9, .9, .9), at)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.42, .47, .58, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .9
for e, r, c in ((2.6, (-.9, .5, 0), (1, .97, .92)), (1.2, (-.7, -.8, 0), (.8, .9, 1))):
    l = bpy.data.lights.new('l', 'SUN'); l.energy = e; l.color = c; o = bpy.data.objects.new('l', l); o.rotation_euler = (math.pi / 2 + r[0], 0, r[1]); sc.collection.objects.link(o)
c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = 8 * 1.42; o = bpy.data.objects.new('c', c); o.location = (3.5 * 1.42, -20, -1.5 * 1.42 + .6); o.rotation_euler = (math.pi / 2, 0, 0); sc.collection.objects.link(o); sc.camera = o
sc.render.engine = 'CYCLES'; sc.cycles.samples = 32; sc.cycles.use_denoising = False; sc.render.film_transparent = True; sc.view_settings.view_transform = 'Standard'
sc.render.resolution_x = 1024; sc.render.resolution_y = 512; sc.render.filepath = sys.argv[2]; bpy.ops.render.render(write_still=True)
