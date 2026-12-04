# Low-poly volumes for film3d.js's hidden-line meshes (nativity.py's figures, bethlehem.py's churches): faces that fill the
# depth buffer, and edges that keep both faces' normals, so a crease (or an open border, or a line drawn on purpose) always
# shows and a smooth edge only where it turns from the camera (a silhouette). write() saves the mesh built so far:
#   u32 nV, nT, nE | i16 vertices x3 (in 1/unit m: mm by default) | u16 triangles x3 | u16 edges x2 | i8 their normals x6 |
#   u8 [k0, k1, crease]
import numpy as np, struct, os, math
V, T, E = [], [], []                                     # vertices, triangles, edges (i, j, n1, n2, k0, k1, crease)
XF = [0.0, 0.0, 0.0]                                     # where the figure being built stands: x, y, facing (0 = into the stable)

def place(p):
    x, y, a = XF; c, s = math.cos(a), math.sin(a)       # figure space: forward +y, right +x
    return np.array([x + p[0]*c + p[1]*s, y - p[0]*s + p[1]*c, p[2]])

def mesh(pts, faces, refs, k=1.0, sharp=35, force=(), edges=True):
    """faces: index tuples (tris or quads, split into tris), each turned to face away from its ref point"""
    P = [place(p) for p in pts]; base = len(V); V.extend(P)
    tris, owner = [], {}
    for f, r in zip(faces, refs):
        for t in ([f] if len(f) == 3 else [(f[0], f[1], f[2]), (f[0], f[2], f[3])]):
            a, b, c = (P[i] for i in t)
            n = np.cross(b - a, c - a); ln = np.linalg.norm(n)
            if ln < 1e-12: continue
            if np.dot(n, (a + b + c)/3 - place(r)) < 0: t = (t[0], t[2], t[1]); n = -n
            tris.append((t, n/ln))
    for j, (t, n) in enumerate(tris):
        T.append(tuple(base + i for i in t))
        for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])): owner.setdefault(tuple(sorted(e)), []).append(n)
    force = {tuple(sorted(e)) for e in force}
    for e, ns in owner.items() if edges else ():
        n1, n2 = ns[0], ns[1] if len(ns) > 1 else ns[0]
        ang = np.degrees(np.arccos(np.clip(np.dot(n1, n2), -1, 1)))
        if len(ns) > 1 and ang < 1 and e not in force: continue      # inside a flat face: never an outline
        crease = len(ns) == 1 or e in force or ang > sharp
        E.append((base + e[0], base + e[1], n1, n2, k, k, crease))

def line(pts, ks):
    """a line drawn as it is, with an intensity per point"""
    base = len(V); V.extend(place(p) for p in pts); z = np.zeros(3)
    for i in range(len(pts) - 1): E.append((base + i, base + i + 1, z, z, ks[i], ks[i+1], True))

def hexa(c, k=1.0):
    """8 corners: the bottom face (4) then the top face above it"""
    m = np.mean(c, 0)
    mesh(c, [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], [m]*6, k)

def box(x0, x1, y0, y1, z0, z1, k=1.0):
    hexa([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], k)

def beam(a, b, ax, wa, wb, k=1.0):
    """a plank from a to b, wa wide along ax and wb thick across it"""
    a, b, ax = np.array(a, float), np.array(b, float), np.array(ax, float)
    d = (b - a)/np.linalg.norm(b - a); u = ax - d*np.dot(ax, d); u = u/np.linalg.norm(u)*wa/2; v = np.cross(d, u); v = v/np.linalg.norm(v)*wb/2
    hexa([a-u-v, a+u-v, a+u+v, a-u+v, b-u-v, b+u-v, b+u+v, b-u+v], k)

def loft(rings, n=14, k=1.0, caps=(True, True), bands=(), zig=None, domes=None):
    """rings: (centre, e1, e2): an ellipse c + cos e1 + sin e2. bands: ring indices drawn as lines (a belt, a swaddling
    band). zig: lift every other point of the last ring by this much (a crown's points). The caps rise to a point (domes,
    by default half the end ring's radius): a flat cap seen from below would show its rim as an outline"""
    pts, faces, refs, force = [], [], [], []
    for r, (c, e1, e2) in enumerate(rings):
        for i in range(n):
            a = 2*math.pi*i/n
            p = np.array(c, float) + math.cos(a)*np.array(e1, float) + math.sin(a)*np.array(e2, float)
            if zig and r == len(rings) - 1 and i % 2 == 0: p = p + np.array([0, 0, zig])
            pts.append(p)
    for r in range(len(rings) - 1):
        m = (np.array(rings[r][0], float) + np.array(rings[r+1][0], float))/2
        for i in range(n):
            j = (i + 1) % n; faces.append((r*n + i, r*n + j, (r+1)*n + j, (r+1)*n + i)); refs.append(m)
    for r in bands: force += [(r*n + i, r*n + (i + 1) % n) for i in range(n)]
    for q, (end, on) in enumerate(zip((0, len(rings) - 1), caps)):
        if not on: continue
        ce, inner = np.array(rings[end][0], float), np.array(rings[1 if end == 0 else end - 1][0], float)
        dome = domes[q] if domes else .25*(np.linalg.norm(rings[end][1]) + np.linalg.norm(rings[end][2]))
        c = len(pts); pts.append(ce + (ce - inner)/np.linalg.norm(ce - inner)*dome)
        for i in range(n): faces.append((end*n + i, end*n + (i + 1) % n, c)); refs.append(inner)
    mesh(pts, faces, refs, k, force=force)

vr = lambda y, z, rx, ry, x=0.0: ((x, y, z), (rx, 0, 0), (0, ry, 0))           # a level ring of a standing body

def ball(c, r, n=12, k=1.0):
    rings = [((c[0], c[1], c[2] + r*math.cos(a)), (r*math.sin(a), 0, 0), (0, r*math.sin(a), 0)) for a in np.linspace(.35, math.pi - .35, 6)]
    loft(rings, n, k, domes=(r*(1 - math.cos(.35)),)*2)

def tube(a, b, r0, r1, n=8, k=1.0, steps=3):
    a, b = np.array(a, float), np.array(b, float); d = (b - a)/np.linalg.norm(b - a)
    e1 = np.cross(d, [0, 0, 1] if abs(d[2]) < .9 else [1, 0, 0]); e1 /= np.linalg.norm(e1); e2 = np.cross(d, e1)
    loft([(a + (b - a)*s, e1*(r0 + (r1 - r0)*s), e2*(r0 + (r1 - r0)*s)) for s in np.linspace(0, 1, steps)], n, k)

def lathe(c, prof, n=12, k=1.0):
    """a turned vessel standing at c: (radius, height) from the foot up"""
    loft([((c[0], c[1], c[2] + h), (r, 0, 0), (0, r, 0)) for r, h in prof], n, k)

def crown(z, r, h, pts=5):
    loft([vr(.0, z, r, r), vr(.0, z + h*.55, r*1.08, r*1.08)], 2*pts, 1.0, caps=(False, False), zig=h*.45)

def figure(x, y, face):
    XF[:] = [x, y, math.radians(face)]

def pack(unit=1000):
    mm = lambda p: [int(round(c*unit)) for c in p]
    n8 = lambda n: [int(round(c*127)) for c in n]
    Vb = np.array([mm(p) for p in V], '<i2'); Tb = np.array(T, '<u2')
    Eb = np.array([e[:2] for e in E], '<u2'); Nb = np.array([n8(n1) + n8(n2) for _, _, n1, n2, *_ in E], 'i1')
    Kb = np.array([[int(round(k0*255)), int(round(k1*255)), 255 if c else 0] for *_, k0, k1, c in E], 'u1')
    assert len(V) < 65536 and np.abs(Vb).max() < 32767
    b = struct.pack('<3I', len(V), len(T), len(E)) + Vb.tobytes() + Tb.tobytes() + Eb.tobytes() + Nb.tobytes() + Kb.tobytes()
    b += bytes(-len(b) % 4)
    V.clear(); T.clear(); E.clear()
    return b
def write(out, unit=1000):
    nv, nt, ne = len(V), len(T), len(E); open(out, 'wb').write(pack(unit))
    print(os.path.basename(out), nv, 'vertices', nt, 'triangles', ne, 'edges', os.path.getsize(out)//1024, 'KB')
