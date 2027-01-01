"""Überträgt Bewegungen der CMU-Sammlung (mocap.cs.cmu.edu, frei nutzbar, BVH-Fassung) auf unser Skelett."""
import os, re
import numpy as np
from body import NAMES, BONES
CMU = os.environ.get('CMU', '/home/user/una-dinosauria/cmu-mocap/data')
I = NAMES.index; PAR = [-1 if b[1] is None else I(b[1]) for b in BONES]
SRC = dict(hips='Hips', spine='LowerBack', chest='Spine', upper='Spine1', neck='Neck', head='Head')
for s, S in (('L', 'Left'), ('R', 'Right')):
    SRC.update({f'clav{s}': f'{S}Shoulder', f'arm{s}': f'{S}Arm', f'fore{s}': f'{S}ForeArm', f'hand{s}': f'{S}Hand', f'thigh{s}': f'{S}UpLeg', f'shin{s}': f'{S}Leg', f'foot{s}': f'{S}Foot', f'toe{s}': f'{S}ToeBase'})
CHILD = {**{f'arm{s}': f'fore{s}' for s in 'LR'}, **{f'fore{s}': f'hand{s}' for s in 'LR'}, **{f'thigh{s}': f'shin{s}' for s in 'LR'}, **{f'shin{s}': f'foot{s}' for s in 'LR'}}

def read(f):
    L = open(f'{CMU}/{f}').read().split('\n'); names, par, off, ch, st, i = [], [], [], [], [], 0
    while not L[i].startswith('MOTION'):
        p = L[i].split(); i += 1
        if not p: continue
        if p[0] in ('ROOT', 'JOINT'): names.append(p[1]); par.append(st[-1] if st else -1); cur = len(names) - 1
        elif p[0] == 'End': cur = -2
        elif p[0] == '{': st.append(cur)
        elif p[0] == '}': st.pop()
        elif p[0] == 'OFFSET' and cur >= 0: off.append([float(x) for x in p[1:4]])
        elif p[0] == 'CHANNELS': ch.append(p[2:])
    D = np.array([[float(x) for x in l.split()] for l in L[i + 3:] if l.strip()])
    n = len(D); R = np.zeros((n, len(names), 3, 3)); P = np.zeros((n, len(names), 3)); c = 0
    for j in range(len(names)):
        M = np.broadcast_to(np.eye(3), (n, 3, 3)).copy(); o = np.broadcast_to(np.array(off[j]), (n, 3)).copy()
        for k in ch[j]:
            x = D[:, c]; c += 1; a = 'XYZ'.index(k[0])
            if 'position' in k: o[:, a] = x
            else:
                t = np.radians(x); m = np.zeros((n, 3, 3)); b, d = (a + 1) % 3, (a + 2) % 3
                m[:, a, a] = 1; m[:, b, b] = m[:, d, d] = np.cos(t); m[:, b, d] = -np.sin(t); m[:, d, b] = np.sin(t); M = M @ m
        if par[j] < 0: R[:, j], P[:, j] = M, o
        else: R[:, j] = R[:, par[j]] @ M; P[:, j] = P[:, par[j]] + np.einsum('nij,nj->ni', R[:, par[j]], o)
    return names, P, R
def between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); v = np.cross(a, b); c = a @ b; K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + K + K @ K / (1 + c)
def quat(M):
    from numpy import sqrt
    q = np.empty(M.shape[:-2] + (4,)); t = np.stack([M[..., 0, 0], M[..., 1, 1], M[..., 2, 2]], -1); tr = t.sum(-1)
    for ix in np.ndindex(tr.shape):
        m = M[ix]
        if tr[ix] > 0: s = sqrt(tr[ix] + 1) * 2; q[ix] = [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4]
        else:
            a = int(t[ix].argmax()); b, c = (a + 1) % 3, (a + 2) % 3; s = sqrt(1 + m[a, a] - m[b, b] - m[c, c]) * 2
            q[ix][a] = s / 4; q[ix][b] = (m[a, b] + m[b, a]) / s; q[ix][c] = (m[a, c] + m[c, a]) / s; q[ix][3] = (m[c, b] - m[b, c]) / s
    return q
def retarget(f, joints, low):
    """→ Wurzelposition (Meter), lokale Drehungen [Bild, Knochen, 3, 3], globale Gelenke"""
    names, P, R = read(f); J = {n: i for i, n in enumerate(names)}
    G = np.zeros((len(P), len(NAMES), 3, 3))
    for k, n in enumerate(NAMES):
        if n in SRC:
            j = J[SRC[n]]; A = np.eye(3)
            if n in CHILD: c = CHILD[n]; A = between(joints[I(c)] - joints[k], P[0, J[SRC[c]]] - P[0, j])
            elif n[:-1] == 'hand': A = between(joints[k] - joints[I('fore' + n[-1])], P[0, j] - P[0, J[SRC['fore' + n[-1]]]])
            G[:, k] = R[:, j] @ R[0, j].T @ A
        else: G[:, k] = G[:, PAR[k]]
    foot = min(P[0, J['LeftFoot'], 1], P[0, J['LeftToeBase'], 1])
    scale = (joints[0, 1] - low - .05) / (P[0, 0, 1] - foot)
    root = P[:, 0] * scale
    L = np.array([G[:, k] if PAR[k] < 0 else np.transpose(G[:, PAR[k]], (0, 2, 1)) @ G[:, k] for k in range(len(NAMES))]).transpose(1, 0, 2, 3)
    return root, L
def fk(root, L, joints):
    G = np.zeros_like(L); P = np.zeros(L.shape[:2] + (3,))
    for k in range(len(NAMES)):
        if PAR[k] < 0: G[:, k], P[:, k] = L[:, k], root
        else: p = PAR[k]; G[:, k] = G[:, p] @ L[:, k]; P[:, k] = P[:, p] + np.einsum('nij,j->ni', G[:, p], joints[k] - joints[p])
    return G, P
def ground(root, L, joints, low, per=True):
    """Füße auf den Boden: Höhe so, dass der tiefste Fußpunkt (Sohle) bei 0 liegt"""
    _, P = fk(root, L, joints); m = np.minimum(P[:, [I('footL'), I('footR')], 1].min(1) - (joints[I('footL'), 1] - low), P[:, [I('toeL'), I('toeR')], 1].min(1) - (joints[I('toeL'), 1] - low))
    return m
if __name__ == '__main__':
    import glob, sys
    d = np.load(sys.argv[1]); J, low = d['joints'], float(d['low'])
    for f in sorted(glob.glob(f'{CMU}/010/*.bvh') + glob.glob(f'{CMU}/011/*.bvh')):
        root, L = retarget(f[len(CMU) + 1:], J, low); G, P = fk(root, L, J); m = ground(root, L, J, low)
        r = {s: np.linalg.norm(np.diff(P[1:, I('toe' + s)], axis=0), axis=1) * 120 for s in 'LR'}
        for s in 'LR':
            k = r[s].argmax(); print(f[-9:], s, 'v', r[s].max().round(1), 'bei', k, 'zeh', P[k + 1, I('toe' + s)].round(2), 'start', root[1].round(2), 'ende', root[-1].round(2), 'boden', np.percentile(m[1:], [2, 50]).round(3), 'hipspeed', (np.linalg.norm(root[k + 1] - root[max(1, k - 30)]) * 4).round(1))
