"""Packt Figuren und Bewegungen in zwei kleine Dateien: python pack.py s.npz t.npz ../../src/assets/elfmeter"""
import sys, json, struct
import numpy as np
from scipy.spatial import cKDTree
from body import NAMES, shape, load_obj
from mocap import retarget, fk, ground, quat, PAR, I
S, T, OUT = sys.argv[1:4]
hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
def write(path, head, arrays):
    buf, meta = b'', {}
    for k, a in arrays.items():
        a = np.ascontiguousarray(a); buf += b'\0' * (-len(buf) % 4); meta[k] = [str(a.dtype), len(buf), int(a.size)]; buf += a.tobytes()
    h = json.dumps({**head, 'arrays': meta}, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
    open(path, 'wb').write(struct.pack('<I', len(h)) + h + buf); print(path, len(buf) // 1024, 'KB')

def color(part, d, keep):
    p, n, ao = d[part + '_p'], d[part + '_n'], d[part + '_ao'][:, None]; J, low = d['joints'], float(d['low'])
    c = np.ones((len(p), 3)); h = J[I('head')]; q = p - h
    if part == 'skin':
        c[:] = hexc('#b9805f' if keep else '#d3a083')
        face = (q[:, 1] > 0) & (q[:, 2] > .02)
        eyeL = d['eyes_p'][d['eyes_p'][:, 0] > 0]; ec = (eyeL.max(0) + eyeL.min(0)) / 2; r = [abs(p[:, 0]) - ec[0], p[:, 1] - ec[1], p[:, 2] - ec[2]]
        brow = np.exp(-((r[1] - .0195 + .25 * abs(r[0]) ** 1.3) / .0042) ** 2) * (abs(r[0]) < .021) * face
        c = c * (1 - .7 * brow[:, None]) + hexc('#2a1a12') * .7 * brow[:, None]
        lip = np.exp(-((r[1] + .0665) / .007) ** 2 - (p[:, 0] / .019) ** 4) * (p[:, 2] > ec[2] + .004)
        c = c * (1 - .5 * lip[:, None]) + hexc('#a8504a') * .5 * lip[:, None]
        cheek = np.exp(-((r[0] - .012) / .02) ** 2 - ((r[1] + .035) / .02) ** 2) * face; c *= 1 - cheek[:, None] * np.array([0, .09, .09])
        beard = np.clip((-r[1] - .045) / .02, 0, 1) * face * (p[:, 1] > h[1] - .01); c *= 1 - beard[:, None] * np.array([.2, .16, .12]) * (.8 if keep else .35)
        sock = np.exp(-(r[0] / .02) ** 2 - ((r[1]) / .011) ** 2) * face; c *= 1 - .3 * sock[:, None]
        sc = np.clip((d['scalp'] + .006) / .012, 0, 1) * (p[:, 1] > h[1] + .03); c = c * (1 - .85 * sc[:, None]) + hexc('#191210' if keep else '#3a2517') * .85 * sc[:, None]
    if part == 'hair': c[:] = hexc('#191210' if keep else '#3a2517'); c *= 1 + .35 * np.sin(p[:, [0]] * 900 + p[:, [1]] * 300) * .4
    if part == 'eyes':
        m = (p[:, 0] > 0)
        for s in (m, ~m):
            e = p[s]; k = (e.max(0) + e.min(0)) / 2; rr = np.hypot(e[:, 0] - k[0], e[:, 1] - k[1]); R = (e.max(0) - e.min(0))[0] / 2
            c[s] = np.where((rr < R * .58)[:, None] & (e[:, [2]] > k[2]), hexc('#2b1b10'), hexc('#e9e4de'))
    if part == 'boots':
        y = (p[:, 1] - low + .008); c[:] = hexc('#f4f6f8' if not keep else '#101318'); c[y < .016] = hexc('#ff5a1f' if not keep else '#d8ff3a')
        st = np.abs(((p[:, 2] + y * .7) * 26) % 1 - .5) < .16; c[st & (y > .03) & (y < .075) & (abs(n[:, 0]) > .6)] = hexc('#0a4fa3' if not keep else '#d8ff3a')
    if part == 'gloves':
        c[:] = hexc('#f3f6f2'); back = n[:, 1] > .1; c[back] = hexc('#d8ff3a')
        w = np.minimum(np.linalg.norm(p - J[I('handL')], axis=1), np.linalg.norm(p - J[I('handR')], axis=1)); c[w < .04] = hexc('#12161d')
    return np.clip(c * (ao if part != 'eyes' else np.ones_like(ao)), 0, 1)

def figure(d, keep, prefix):
    arr, head = {}, {}; J, low = d['joints'], float(d['low'])
    def pair(d, part): # Gewichte auf 4
        w = d[part + '_w']; i = np.argsort(-w, 1)[:, :4]; x = np.take_along_axis(w, i, 1); x /= x.sum(1, keepdims=True); q = np.round(x * 255); q[:, 0] += 255 - q.sum(1); return i.astype(np.uint8), q.astype(np.uint8)
    def emit(name, P, N, C, W, X, TRI, uv=None):
        arr[name + '_p'] = np.round(P * 20000).astype(np.int16); arr[name + '_n'] = np.round(N * 127).astype(np.int8); arr[name + '_c'] = np.round(C * 255).astype(np.uint8)
        arr[name + '_j'], arr[name + '_w'] = W, X; arr[name + '_i'] = TRI.astype(np.uint16)
        if uv is not None: arr[name + '_u'] = np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16)
    def pad(a): return np.concatenate([a, np.zeros((len(a), 1), a.dtype)], 1)
    L = [[], [], [], [], [], []]; o = 0
    for k in ('skin', 'hair', 'eyes', 'boots') + (('gloves',) if keep else ()):
        i, w = pair(d, k); g = {'skin': .55, 'hair': .9, 'eyes': .12, 'boots': .3, 'gloves': .8}[k]
        for l, a in zip(L, (d[k + '_p'], d[k + '_n'], np.concatenate([color(k, d, keep), np.full((len(i), 1), g)], 1), i, w, d[k + '_t'] + o)): l.append(a)
        o += len(i)
    emit('a', pad(np.concatenate(L[0])), pad(np.concatenate(L[1])), *[np.concatenate(x) for x in L[2:]])
    # Stoff: vorn/hinten projizierte Textur
    L = [[], [], [], [], [], [], []]; o = 0
    V = dict(shirt=(.36, 1), shorts=(.15, .345), socks=(0, .14))
    for k in ('shirt', 'shorts', 'socks'):
        p, n, t = d[k + '_p'], d[k + '_n'], d[k + '_t'].reshape(-1, 3); ao = d[k + '_ao']
        ed = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1); u, c = np.unique(ed, axis=0, return_counts=True); b = np.unique(u[c == 1]); bp = p[b]
        if k == 'shirt': bp = bp[(bp[:, 1] > J[I('hips'), 1] + .08)]
        if k == 'shorts': bp = bp[bp[:, 1] < J[I('hips'), 1]]
        if k == 'socks': bp = bp[bp[:, 1] > low + .25]
        dist = cKDTree(bp).query(p)[0]; trim = np.clip((.03 - dist) / .012, 0, 1) if k != 'socks' else np.clip((.055 - dist) / .008, 0, 1)
        x = abs(p[:, 0]).max() * 1.02; y0, y1 = p[:, 1].min() - .005, p[:, 1].max() + .005; head[k] = [x, y0, y1, *V[k]]
        back = n[t].mean(1)[:, 2] < 0; i, w = pair(d, k)
        for s in (False, True):
            tt = t[back == s]; ids, inv = np.unique(tt, return_inverse=True); q = p[ids]
            sx = -1 if s else 1; uu = .25 + sx * q[:, 0] / x * .245 + (.5 if s else 0); v0, v1 = V[k]; vv = v0 + (q[:, 1] - y0) / (y1 - y0) * (v1 - v0)
            C = np.stack([ao[ids], trim[ids], np.full(len(ids), {'shirt': 0, 'shorts': .5, 'socks': 1}[k])], 1)
            for l, a in zip(L, (q, n[ids], C, i[ids], w[ids], inv.reshape(-1) + o, np.stack([uu, vv], 1))): l.append(a)
            o += len(ids)
    emit('k', pad(np.concatenate(L[0])), pad(np.concatenate(L[1])), pad(np.concatenate(L[2])), *[np.concatenate(x) for x in L[3:6]], uv=np.concatenate(L[6]))
    head.update(joints=np.round(J, 5).tolist(), low=low, names=NAMES, parents=PAR)
    write(f'{OUT}/{prefix}.bin', head, arr)

s, t = np.load(S), np.load(T)
figure(s, False, 'schuetze'); figure(t, True, 'torwart')
J, low = s['joints'], float(s['low'])
CL = {'kick0': ('010/10_06', 411 - 102, 500, 411, 2), 'kick1': ('010/10_03', 135 - 102, 215, 135, 2), 'kick2': ('010/10_05', 302 - 102, 385, 302, 2), 'jubel': ('013/13_29', 60, 400, 0, 4),
      'salto': ('088/88_01', 1, 135, 0, 4), 'rad': ('088/88_05', 1, 130, 0, 4), 'kasatschok': ('090/90_30', 500, 900, 0, 4), 'moonwalk': ('090/90_32', 250, 620, 0, 4), 'apresski': ('018/18_15', 200, 760, 0, 4)}
arr, head = {}, {}
for n, (f, a, b, c, st) in CL.items():
    root, L = retarget(f + '.bvh', J, low); off = np.percentile(ground(root, L, J, low)[a:b], 4 if 'kick' in n or n == 'gehen' else 2); root[:, 1] -= off
    _, P = fk(root, L, J); fr = np.arange(a + (c - a) % st, b, st); toe = None
    if c:  # Ball liegt dort, wo der Spann beim Treffen ist; Flugrichtung = Bewegung des Fußes
        m = (P[c, I('footR')] + P[c, I('toeR')]) / 2; toe = [float(m[0]) + .03, float(m[2]) + .17]; v = P[c + 2, I('toeR')] - P[c - 2, I('toeR')]; print(n, 'ball', toe, 'richtung', np.degrees(np.arctan2(v[0], v[2])).round(), 'höhe', m[1].round(2), 'kontakt s', (c - a) / 120)
    q = quat(L[fr]); 
    for k in range(1, len(q)): q[k] *= np.where((q[k] * q[k - 1]).sum(-1, keepdims=True) < 0, -1, 1)
    use = [k for k, x in enumerate(NAMES) if not x.startswith(('thumb', 'fing'))]
    arr[n + '_q'] = np.round(q[:, use] * 32767).astype(np.int16); arr[n + '_r'] = root[fr].astype(np.float32)
    head[n] = dict(fps=120 / st, n=len(fr), hit=(c - fr[0]) / 120 if c else None, ball=toe)
write(f'{OUT}/moves.bin', dict(clips=head, bones=use), arr)
