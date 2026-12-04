# The Nativity for the Christmas film (assets/hero3d/xmas/nativity.bin): a gabled wooden stable with the manger and the
# Child, Mary kneeling, Joseph with his staff and the three kings with their gifts, as low-poly volumes for film3d.js's
# hidden-line style: the faces fill the depth buffer, the edges are drawn as lines. Life-size metres, x to the right as
# seen from the front, y into the stable, z up, origin at the middle of its open front on the ground; film3d.js turns it
# to face the camera's approach, scales it and stands it on xmeta's 'manger' pin.
# Each edge keeps its two faces' normals: a crease (or an open border, or a line drawn on purpose) always shows, a smooth
# edge only where it turns from the camera (a silhouette), so the rounded figures read by their outlines.
#   nativity.bin  u32 nV, nT, nE | i16 vertices (mm) x3 | u16 triangles x3 | u16 edges x2 | i8 their normals x6 | u8 [k0, k1, crease]
import numpy as np, struct, os, math
D = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(D, '..', '..', 'assets', 'hero3d', 'xmas', 'nativity.bin')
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

# ---- the stable: 5 m by 3.4 m, eaves at 2.2 m, ridge 3.7 m; open at the front, boarded at the back and in the front gable
XF[:] = [0, 0, 0]
W2, DP, EV, RG, OV = 2.5, 3.4, 2.16, 3.62, 2.85          # half width, depth, top of the posts, ridge (underside), eaves' reach
sl = (RG - 2.12)/OV                                       # roof slope
zr = lambda x: RG - sl*abs(x)                             # underside of the roof
for x in (-W2 + .07, W2 - .07):
    for y in (.07, DP - .07): box(x - .07, x + .07, y - .07, y + .07, 0, EV)                         # posts
    box(x - .07, x + .07, -.05, DP + .05, EV, EV + .14)                                               # side plates
    for z in (.5, 1.05, 1.6): box(x + (.07 if x > 0 else -.12), x + (.12 if x > 0 else -.07), .07, DP - .07, z - .055, z + .055, .8)   # side rails
box(-W2 - .1, W2 + .1, 0, .14, EV, EV + .14)                                                          # front beam
for s in (-1, 1):                                         # the two roof slopes, 7 cm thick, overhanging front and back
    n = np.array([s*sl, 0, 1])/math.hypot(sl, 1)*.07
    lo, hi = np.array([s*OV, 0, 2.12]), np.array([0, 0, RG])
    c = [lo + [0, -.35, 0], hi + [0, -.35, 0], hi + [0, DP + .35, 0], lo + [0, DP + .35, 0]]
    hexa(c + [p + n for p in c])
    for f in (.2, .4, .6, .8):                            # board joints along the slope
        p = lo + (hi - lo)*f + n*1.08
        line([p + [0, -.35, 0], p + [0, DP + .35, 0]], [.4, .4])
    a = np.array([s*(OV + .1), -.1, 2.12 - .1*sl + .05]); b = np.array([-s*.45, -.1, RG + .05 + .45*sl])
    beam(a, b, (0, 1, 0), .1, .12)                        # the rafters crossed above the ridge
def boards(y0, y1, xs, zb, k):
    for x0, x1 in zip(xs[:-1], xs[1:]):
        x0, x1 = x0 + .006, x1 - .006
        hexa([(x0, y0, zb), (x1, y0, zb), (x1, y1, zb), (x0, y1, zb), (x0, y0, zr(x0) - .01), (x1, y0, zr(x1) - .01), (x1, y1, zr(x1) - .01), (x0, y1, zr(x0) - .01)], k)
boards(DP - .07, DP - .02, np.linspace(-W2, W2, 21), 0, .55)                                          # back wall
boards(.0, .04, [-2.2, -1.65, -1.1, -.55, 0, .55, 1.1, 1.65, 2.2], EV + .14, .55)                     # front gable

# ---- the manger on crossed legs, straw spilling over its rim, the Child swaddled in it
MY, MZ = 1.95, .74
hexa([(-.36, MY - .13, .44), (.36, MY - .13, .44), (.36, MY + .13, .44), (-.36, MY + .13, .44),
      (-.5, MY - .24, MZ), (.5, MY - .24, MZ), (.5, MY + .24, MZ), (-.5, MY + .24, MZ)])
for x in (-.4, .4):
    beam((x, MY - .32, 0), (x, MY + .13, .5), (1, 0, 0), .06, .05)
    beam((x, MY + .32, 0), (x, MY - .13, .5), (1, 0, 0), .06, .05)
rng = np.random.default_rng(7)
for i in range(22):                                       # straw over the rim
    side = rng.integers(4); u = rng.uniform(-1, 1)
    p = [(u*.5, MY - .24, MZ), (u*.5, MY + .24, MZ), (-.5, MY + u*.24, MZ), (.5, MY + u*.24, MZ)][side]
    d = [(0, -1), (0, 1), (-1, 0), (1, 0)][side]; L = rng.uniform(.08, .18)
    line([p, (p[0] + d[0]*L*.7 + rng.uniform(-.04, .04), p[1] + d[1]*L*.7, MZ + rng.uniform(-.05, .05))], [.7, .35])
for i in range(26):                                       # straw on the floor
    r, a = 1.4*math.sqrt(rng.uniform()), rng.uniform(0, 2*math.pi); x, y = r*math.cos(a)*.9, MY + r*math.sin(a)*.6
    b = rng.uniform(0, math.pi); L = rng.uniform(.1, .22)
    line([(x, y, .01), (x + L*math.cos(b), y + L*math.sin(b), .01)], [.3, .3])
CZ = MZ + .085
loft([((x, MY, CZ), (0, r, 0), (0, 0, r*.9)) for x, r in ((.25, .045), (.2, .07), (.12, .088), (.03, .095), (-.07, .095), (-.14, .085))], 12, 1.0, bands=(3, 4))
ball((-.215, MY, CZ + .015), .075, 10)

# ---- Mary, kneeling at the left of the manger, veiled, her head bowed to the Child, hands joined
figure(-.95, 1.85, 110)
loft([vr(.02, 0, .27, .38), vr(0, .1, .26, .36), vr(-.04, .26, .23, .27), vr(-.03, .4, .19, .17), vr(0, .55, .2, .15),
      vr(.03, .68, .21, .14), vr(.07, .76, .16, .14), vr(.1, .86, .12, .13), vr(.11, .94, .1, .11), vr(.11, .99, .06, .07)], 16)
beam((0, .17, .5), (0, .26, .66), (1, 0, 0), .07, .06)    # hands

# ---- Joseph, standing at the right of the manger with his staff
figure(1.05, 2.45, -120)
loft([vr(0, 0, .27, .23), vr(0, .45, .23, .19), vr(0, .95, .21, .16), vr(0, 1.25, .22, .15), vr(0, 1.4, .23, .15),
      vr(.01, 1.46, .12, .11), vr(.02, 1.49, .07, .07)], 16, bands=(2,))
loft([vr(.0, 1.4, .2, .16), vr(.01, 1.5, .15, .14), vr(.02, 1.6, .13, .13), vr(.02, 1.69, .11, .11), vr(.02, 1.75, .06, .07)], 16)   # his head-cloth
tube((.2, 0, 1.38), (.3, .17, 1.12), .055, .045)          # his arm to the staff
line([(.32, .2, 0), (.32, .2, 1.7), (.33, .2, 1.8), (.38, .2, 1.86), (.44, .2, 1.84), (.46, .2, 1.78), (.43, .2, 1.73)], [1]*7)

# ---- the three kings, come in from the right: one kneels with a casket, two stand with an urn and a jar
def king(standing):
    if standing:
        loft([vr(0, 0, .3, .27), vr(0, .5, .25, .21), vr(0, 1.0, .22, .17), vr(0, 1.28, .23, .16), vr(0, 1.42, .24, .16),
              vr(.01, 1.48, .12, .11), vr(.02, 1.51, .07, .07)], 16, bands=(2,))
        ball((0, .03, 1.62), .105); crown(1.685, .095, .13); s, z = 1.36, 1.1
    else:
        loft([vr(.05, 0, .3, .4), vr(.02, .12, .28, .37), vr(-.02, .3, .24, .28), vr(-.01, .46, .21, .18), vr(.02, .64, .22, .15),
              vr(.05, .78, .24, .15), vr(.07, .84, .12, .11), vr(.08, .87, .07, .07)], 16, bands=(3,))
        ball((0, .1, .98), .105); crown(1.045, .095, .13); s, z = .76, .66
    for x in (-.2, .2): tube((x, .03, s), (x*.4, .3, z), .055, .045)
    return z
figure(1.75, .45, -75)
z = king(False); box(-.13, .13, .3, .46, z - .02, z + .1); hexa([(-.14, .29, z + .1), (.14, .29, z + .1), (.14, .47, z + .1), (-.14, .47, z + .1), (-.1, .33, z + .16), (.1, .33, z + .16), (.1, .43, z + .16), (-.1, .43, z + .16)])
figure(2.95, -.25, -70)
z = king(True); lathe((0, .36, z - .1), [(.045, 0), (.08, .06), (.07, .13), (.045, .16), (.06, .19), (.02, .24)])
figure(4.0, -.85, -65)
z = king(True); lathe((0, .35, z - .16), [(.05, 0), (.065, .14), (.045, .24), (.055, .27), (.035, .3), (.01, .34)])

# ---- the ground: the square as a hidden face (so the streets below it never show through), and scan lines across the
# view, fading out round the stable
XF[:] = [0, 0, 0]
ring = [(1 + 22*math.cos(a), 1 + 22*math.sin(a), -.03) for a in np.linspace(0, 2*math.pi, 33)[:-1]]
mesh(ring + [(1, 1, -.03)], [(i, (i + 1) % 32, 32) for i in range(32)], [(1, 1, -1)]*32, edges=False)
for y in np.arange(-2.6, 4.7, .4):
    xs = np.linspace(-5.5, 6.5, 13)
    k = [.3*max(0, 1 - ((x - .5)/6)**2 - ((y - 1)/4)**2)**2 for x in xs]
    line([(x, y, .005) for x in xs], k)

# ---- write
mm = lambda p: [int(round(c*1000)) for c in p]
n8 = lambda n: [int(round(c*127)) for c in n]
Vb = np.array([mm(p) for p in V], '<i2'); Tb = np.array(T, '<u2')
Eb = np.array([e[:2] for e in E], '<u2'); Nb = np.array([n8(n1) + n8(n2) for _, _, n1, n2, *_ in E], 'i1')
Kb = np.array([[int(round(k0*255)), int(round(k1*255)), 255 if c else 0] for *_, k0, k1, c in E], 'u1')
assert len(V) < 65536 and np.abs(Vb).max() < 32767
open(OUT, 'wb').write(struct.pack('<3I', len(V), len(T), len(E)) + Vb.tobytes() + Tb.tobytes() + Eb.tobytes() + Nb.tobytes() + Kb.tobytes())
print('nativity', len(V), 'vertices', len(T), 'triangles', len(E), 'edges', sum(e[6] for e in E), 'always drawn', os.path.getsize(OUT)//1024, 'KB')
