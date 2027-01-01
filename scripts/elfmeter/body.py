"""Liest das MakeHuman-Grundmodell (CC0), formt einen Fußballer und liefert Netz, Knochen und Gewichte."""
import json, os, re
import numpy as np
MH = os.environ.get('MH', '/home/user/makehumancommunity/makehuman/makehuman/data')

def load_obj():
    v, vt, faces, groups, g = [], [], [], {}, None
    for l in open(f'{MH}/3dobjs/base.obj'):
        p = l.split()
        if not p: continue
        if p[0] == 'v': v.append([float(x) for x in p[1:4]])
        elif p[0] == 'vt': vt.append([float(x) for x in p[1:3]])
        elif p[0] == 'g': g = p[1]; groups.setdefault(g, [])
        elif p[0] == 'f':
            q = [x.split('/') for x in p[1:]]
            groups[g].append(len(faces)); faces.append(([int(x[0]) - 1 for x in q], [int(x[1]) - 1 if len(x) > 1 and x[1] else 0 for x in q]))
    return np.array(v), np.array(vt), faces, groups

def target(v, name, w):
    for l in open(f'{MH}/targets/{name}.target'):
        if l[0] == '#' or not l.strip(): continue
        p = l.split(); v[int(p[0])] += w * np.array([float(x) for x in p[1:4]])

def shape(v, muscle=.55, tall=.3, race='caucasian', extra=()):
    v = v.copy()
    target(v, f'macrodetails/{race}-male-young', 1)
    target(v, 'macrodetails/universal-male-young-averagemuscle-averageweight', 1 - muscle)
    target(v, 'macrodetails/universal-male-young-maxmuscle-averageweight', muscle)
    target(v, 'macrodetails/height/male-young-averagemuscle-averageweight-maxheight', tall)
    for n, w in extra: target(v, n, w)
    return v

# Unsere 29 Knochen: Name, Elternteil, MakeHuman-Knochen (deren Gewichte zusammenfallen), Gelenk = Kopf des ersten
BONES = [
    ('hips', None, ['root', 'pelvis.L', 'pelvis.R'], 'spine05'),
    ('spine', 'hips', ['spine05', 'spine04'], 'spine04'), ('chest', 'spine', ['spine03', 'spine02'], 'spine03'), ('upper', 'chest', ['spine01', 'breast.L', 'breast.R'], 'spine01'),
    ('neck', 'upper', ['neck01', 'neck02'], 'neck01'), ('head', 'neck', ['neck03', 'head'], 'neck03'),
]
for s, S in (('L', 'L'), ('R', 'R')):
    BONES += [(f'clav{s}', 'upper', [f'clavicle.{S}', f'shoulder01.{S}'], f'clavicle.{S}'),
        (f'arm{s}', f'clav{s}', [f'upperarm01.{S}', f'upperarm02.{S}'], f'upperarm01.{S}'), (f'fore{s}', f'arm{s}', [f'lowerarm01.{S}', f'lowerarm02.{S}'], f'lowerarm01.{S}'),
        (f'hand{s}', f'fore{s}', [f'wrist.{S}'] + [f'metacarpal{i}.{S}' for i in (1, 2, 3, 4)], f'wrist.{S}'),
        (f'thumb{s}', f'hand{s}', [f'finger1-{i}.{S}' for i in (1, 2, 3)], f'finger1-1.{S}'),
        (f'fingA{s}', f'hand{s}', [f'finger{k}-1.{S}' for k in (2, 3, 4, 5)], f'finger3-1.{S}'), (f'fingB{s}', f'fingA{s}', [f'finger{k}-{i}.{S}' for k in (2, 3, 4, 5) for i in (2, 3)], f'finger3-2.{S}'),
        (f'thigh{s}', 'hips', [f'upperleg01.{S}', f'upperleg02.{S}'], f'upperleg01.{S}'), (f'shin{s}', f'thigh{s}', [f'lowerleg01.{S}', f'lowerleg02.{S}'], f'lowerleg01.{S}'),
        (f'foot{s}', f'shin{s}', [f'foot.{S}'], f'foot.{S}'), (f'toe{s}', f'foot{s}', [f'toe{k}-{i}.{S}' for k in range(1, 6) for i in (1, 2, 3)], f'toe3-1.{S}')]
NAMES = [b[0] for b in BONES]

def skeleton(v):
    sk = json.load(open(f'{MH}/rigs/default.mhskel')); B, J = sk['bones'], sk['joints']
    jp = lambda n: v[J[n]].mean(0)
    head = np.array([jp(B[b[3]]['head']) for b in BONES])
    # Hüfte: Mitte der Oberschenkelköpfe
    i = NAMES.index
    head[0] = (head[i('thighL')] + head[i('thighR')]) / 2 + [0, .25, 0]
    w = json.load(open(f'{MH}/rigs/default_weights.mhw'))['weights']
    owner = {m: k for k, b in enumerate(BONES) for m in b[2]}
    def find(n):
        while n not in owner: n = B[n]['parent']
        return owner[n]
    W = np.zeros((len(v), len(BONES)))
    for n, l in w.items():
        k = find(n)
        for a, x in l: W[a, k] += x
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    tails = {k: jp(B[k]['tail']) for k in ('head', 'wrist.L', 'wrist.R')}
    return head, W, tails
if __name__ == '__main__':
    v, vt, f, g = load_obj(); print(len(v), {k: len(x) for k, x in g.items() if not k.startswith('joint')})
    v = shape(v); h, W, t = skeleton(v)
    for n, p in zip(NAMES, h): print(n, p.round(2))
    b = v[[i for k in g['body'] for i in f[k][0]]]; print(b.min(0), b.max(0), W[[i for k in g['body'] for i in f[k][0]]].sum(1).min())
