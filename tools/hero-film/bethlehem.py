# Bethlehem at Christmas: the town's ground and the lit way to the stable (assets/hero3d/xmas/). Run after xmas.py and
# nativity.py: it reads patch.png and xmeta.json, and writes
#   town.png       the town's own height map, 12 m grid, 300 x 300 round the Church of the Nativity: patch.png's 120 m grid
#                  smoothed (cubic), with Manger Square levelled to the stable's ground; patch.png's encoding, one level (B: the
#                  square, whose scan lines its paving dims as water's are)
#   bethlehem.bin  OpenStreetMap buildings round Manger Square, city.bin's format, metres from the Church; each stands on the
#                  lowest point of the town's ground under it, so none floats
#   town.bin       u32 n, then n x [u32 primitive (1 points, 2 triangles, 3 line strip), u32 count], then the vertices, 10 bytes
#                  each: i16 x, y (dm from the Church), u16 ground, height above it (dm), u8 order, u8 intensity (a strip
#                  runs on through a step at intensity 0, so its lines break there). Batches:
#                  streets' edges, the square's paving, the light strings' wires, light on the street, lanterns, bulbs, windows,
#                  the hamlets' paths, their torches, the old town's houses' details (roof rims, arched doors and windows)
#   xmeta.json     + 'town' (the map's grid) and 'way' (Star Street to Manger Square, [x, y, ground] every 10 m: the camera's)
# The way is Star Street (OSM 'Star', the pilgrims' route to the Church of the Nativity, by which the Christmas procession
# comes to Manger Square) from its north end down to the square: lanterns on the walls on both sides, strings of lights
# across it, pools of light on the paving; and a few windows over the street are lit.
# Inputs: osm/bethlehem-buildings.json (see xmas.py), osm/bethlehem-streets.json (Overpass, (31.6985,35.1985,31.7105,35.2160):
#         way["highway"]; way["place"="square"]; way["area:highway"]; relation["place"="square"]; out tags geom;)
import numpy as np, json, os, math, struct, re
from PIL import Image
from scipy.ndimage import map_coordinates, uniform_filter1d
from scipy.spatial import cKDTree
import lowpoly as lp
from skimage.measure import approximate_polygon
D = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(D, '..', '..', 'assets', 'hero3d', 'xmas')
LON0, LAT0 = 7.4, 46.6
KX, KY = 111320*math.cos(math.radians(LAT0)), 110574.0
meta = json.load(open(f'{OUT}/xmeta.json'))
B = np.array(meta['bethlehem']); P0 = meta['patch']
loc = lambda q: np.array([(q['lon']-LON0)*KX, (q['lat']-LAT0)*KY]) - B   # metres from the Church
EX = 1.6                                                   # the film's height exaggeration over Bethlehem (film3d.js)

def dm_heights(png, n, hoff):                             # level 0 as the shader reads it: rows from the south, metres
    a = np.asarray(Image.open(png).convert('RGB')).astype(np.int64)[:n, :n]
    return ((a[..., 0]*256 + a[..., 1])/10.0 - hoff)[::-1]

def bilinear(H, e0, n0, step):                            # LINE_VS's hLvl at level 0, x/y in metres from the Church
    def at(x, y):
        n = H.shape[0]
        gx = np.clip((B[0] + np.asarray(x) - e0)/step, 0, n - 2); gy = np.clip((B[1] + np.asarray(y) - n0)/step, 0, n - 2)
        cx, cy = np.floor(gx).astype(int), np.floor(gy).astype(int); fx, fy = gx - cx, gy - cy
        return (H[cy, cx]*(1-fx) + H[cy, cx+1]*fx)*(1-fy) + (H[cy+1, cx]*(1-fx) + H[cy+1, cx+1]*fx)*fy
    return at

# ---- OpenStreetMap: streets, the square
streets = json.load(open(f'{D}/osm/bethlehem-streets.json'))['elements']
SQ = [np.array([loc(q) for q in e['geometry']]) for e in streets if e['tags'].get('area') == 'yes' and 'Manger Square' in (e['tags'].get('name:en'), e['tags'].get('name'))]
assert len(SQ) == 2, 'the square: both pedestrian areas'

def inside(p, poly):                                      # even-odd, p: (..., 2)
    x, y = p[..., 0:1], p[..., 1:2]; a, b = poly[:-1], poly[1:]
    c = ((a[:, 1] > y) != (b[:, 1] > y)) & (x < (b[:, 0] - a[:, 0])*(y - a[:, 1])/(b[:, 1] - a[:, 1] + 1e-12) + a[:, 0])
    return c.sum(-1) % 2 == 1

def dist(p, poly):                                        # to the outline
    a, b = poly[:-1], poly[1:]; ab = b - a
    t = np.clip(((p[..., None, :] - a)*ab).sum(-1)/((ab*ab).sum(-1) + 1e-12), 0, 1)
    return np.hypot(*np.moveaxis(p[..., None, :] - a - t[..., None]*ab, -1, 0)).min(-1)

# ---- town.png: cubic through the 120 m grid; the square flat at the stable's ground, eased into the slopes over 20 m
Hp = dm_heights(f'{OUT}/patch.png', P0['cols'], P0['hoff'])
ST, NT = 12.0, 300
e0t, n0t = float(B[0] - ST*NT/2), float(B[1] - ST*NT/2)
gy, gx = np.mgrid[0:NT, 0:NT].astype(float)
Ht = map_coordinates(Hp, [(n0t + gy*ST - P0['n0'])/P0['step'], (e0t + gx*ST - P0['e0'])/P0['step']], order=3, mode='nearest')
G0 = meta['pins']['manger'][2]                             # the stable's ground: the film's camera rests 4.6 m over it
pts = np.stack([e0t + gx*ST - B[0], n0t + gy*ST - B[1]], -1)
dsq = np.minimum.reduce([np.where(inside(pts, s), 0, dist(pts, s)) for s in SQ])
k = np.clip(dsq/20, 0, 1); k = k*k*(3 - 2*k)
Ht = G0 + (Ht - G0)*k
dmT = np.clip(np.round((Ht + 500)*10), 0, 65535).astype(np.uint16)[::-1]
paved = np.where(dsq[::-1] == 0, 255, 0).astype(np.uint8)   # B: the square, where its paving takes over from the scan lines (as water dims them)
Image.fromarray(np.stack([(dmT >> 8).astype(np.uint8), (dmT & 255).astype(np.uint8), paved], -1)).save(f'{OUT}/town.png', optimize=True)
th = bilinear(dm_heights(f'{OUT}/town.png', NT, 500), e0t, n0t, ST)
print('town.png', os.path.getsize(f'{OUT}/town.png')//1024, 'KB', 'square', round(float(th(-63, 3)), 2), 'camera spot', round(float(th(-64.4, -15.4)), 2))

def resample(P, step):                                    # a polyline every step metres: points, unit tangents, distances
    L = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])
    s = np.linspace(0, L[-1], max(int(round(L[-1]/step)), 1) + 1)
    Q = np.stack([np.interp(s, L, P[:, 0]), np.interp(s, L, P[:, 1])], -1)
    T = np.gradient(Q, axis=0); T /= np.hypot(*T.T)[:, None] + 1e-12
    return Q, T, s

# ---- the way: Star Street from its north end to Manger Square (OSM ways, in order)
byid = {e['id']: e for e in streets}
WAY = [37140283, 339905694, 606809912, 606809909, 426134631, 37140155]
assert all(byid[i]['tags'].get('name:en') in ('Star', 'Paul VI') for i in WAY)
C = [np.array([loc(q) for q in byid[i]['geometry']]) for i in WAY]
C = np.concatenate([c[1:] if j and np.hypot(*(c[0] - C[j-1][-1])) < .5 else c for j, c in enumerate(C)])
CQ = resample(C, 2.0)[0]; SQC = np.concatenate([resample(s, 4.0)[0] for s in SQ])
CORE = cKDTree(np.concatenate([CQ, SQC]))                  # the old town: along the way and round the square

# ---- Bethlehem as it was: the old town along the way, and hamlets on the hills round it, each with a path down to the
# town; the shepherds walk them (film3d.js) and lights mark them, so the way is joined from every side. A path ends on the
# way, or on the square for the hamlets beyond it. The kings come from the east on their own path, which they never finish
rng = np.random.default_rng(11)
def bend(a, b, k):                                        # a path from a to b, bowed to one side by k of its length
    d = b - a; L = np.hypot(*d); n = np.array([-d[1], d[0]])/L; m = (a + b)/2 + n*L*k
    u = np.linspace(0, 1, int(L/2) + 2)[:, None]
    return resample((1 - u)**2*a + 2*u*(1 - u)*m + u*u*b, 5.0)[0]
HAM, PATHS = [], []
JOIN = np.concatenate([CQ[30:-15], SQC])                   # where a path may come in: not the way's first 60 m
for bear, r, k in ((40, 1080, .18), (85, 1180, -.15), (128, 1020, .2), (172, 1120, -.12), (218, 1060, .16), (262, 1160, -.2), (302, 1000, .14)):
    b = math.radians(bear); c = np.array([math.sin(b), math.cos(b)])*r
    t = JOIN[np.argmin(np.hypot(*(JOIN - c).T))]
    d = (t - c)/np.hypot(*(t - c)); HAM.append((c, math.atan2(d[0], d[1])))
    PATHS.append(bend(c + d*36, t, k))
b = math.radians(100); KA = np.array([math.sin(b), math.cos(b)])*760
KP = bend(KA, CQ[int(560/2)], .12)                          # the kings' path, to the way's middle
PT = cKDTree(np.concatenate([np.concatenate([resample(P, 1.5)[0] for P in PATHS]), resample(KP, 1.5)[0]]))
print('hamlets', len(HAM), 'paths', [int(len(P)*5) for P in PATHS], 'm, the kings', int(len(KP)*5), 'm')

# ---- buildings round Manger Square, as city.bin
num = lambda v: float(m.group()) if (m := re.match(r'[\d.]+', str(v).replace(',', '.'))) else 0.0
recs, walls, HOUSES = [], [], []                           # walls: (a, b, ground, height) for the windows; the old town's houses
hsh = lambda i, k: ((i*2654435761 + k*40503) % 1000)/1000
DOMES = []                                                 # (x, y, z over the stable's ground as drawn, radius): domes.bin
def dome(P, gr, h, i):
    # a low dome on a flat roof, as old houses here have, on the roof's middle (film3d.js draws one dome, dome.bin, at each)
    c = P.mean(0)
    if not inside(c[None], np.vstack([P, P[:1]]))[0]: return
    r = .8*dist(c[None], np.vstack([P, P[:1]]))[0]
    if r < 1.5: return
    DOMES.append((*c, gr*EX + h - G0*EX, min(r, 3.4)))
# the old town's churches, as OpenStreetMap has them (and the bell tower it maps south-west of the square), modelled below
CHURCH = {550081368: 'nativity', 551971928: 'catherine', 313843776: 'milk', 1540080764: 'syriac', 1509307258: 'lutheran',
          344437331: 'sacred', 1168437830: 'melkite', 1555122980: 'tower'}
CH, UPPER, NEAR = {}, [], []
for el in json.load(open(f'{D}/osm/bethlehem-buildings.json'))['elements']:
    tg = el.get('tags', {})
    rings = [el['geometry']] if el['type'] == 'way' else [m['geometry'] for m in el.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
    if el['id'] in CHURCH: CH[CHURCH[el['id']]] = np.array([loc(q) for q in rings[0]]); continue
    hot = tg.get('name:en') == 'Church of the Nativity'
    # the old town's houses as they were: one storey or two, by the building's id; the basilica's nave about 13 m
    h = 13.0 if hot else 3.3 + 1.1*hsh(el['id'], 1) if hsh(el['id'], 2) < .62 else 5.4 + 1.3*hsh(el['id'], 1)
    for g in rings:
        P = np.array([loc(q) for q in g])
        if len(P) < 4: continue
        P = approximate_polygon(P, 1.0)
        if len(P) < 4 or np.hypot(*(P.max(0) - P.min(0))) < 9: continue
        if 0.5*np.sum(P[:-1, 0]*P[1:, 1] - P[1:, 0]*P[:-1, 1]) < 0: P = P[::-1]
        rc = float(np.hypot(*P[:-1].mean(0)))
        fade = 1 - min(max((rc - 1350)/300, 0), 1)**2      # the town fades out in a circle
        if fade <= .04 or len(P) > 256: continue
        e = np.concatenate([np.linspace(P[i], P[i+1], int(np.hypot(*(P[i+1] - P[i]))//4) + 2) for i in range(len(P) - 1)])
        area = .5*np.sum(P[:-1, 0]*P[1:, 1] - P[1:, 0]*P[:-1, 1])
        # only the old town (by the way and the square), no large modern blocks, nothing on a path
        if not hot and (CORE.query(e)[0].min() > 150 or area > 900 or PT.query(e)[0].min() < 3.5): continue
        gr = float(th(e[:, 0], e[:, 1]).min())               # on its lowest ground: walls go down into the slope, never float
        P = P[:-1]; q = np.round(P).astype(int)
        if not hot and CORE.query(e)[0].min() < 70:       # seen close from the way: modelled as a house (houses.bin, below)
            NEAR.append((P, gr, h, el['id'])); walls += [(P[i], P[(i+1) % len(P)], gr, h) for i in range(len(P))]; continue
        recs.append(struct.pack('<BHHBB', len(q), int(h*10), int(round(gr*10)), 1 if hot else 0, int(fade*255)) + np.asarray(q, '<i2').tobytes())
        walls += [(P[i], P[(i+1) % len(P)], gr, h) for i in range(len(P))]
        if not hot: HOUSES.append((P, gr, h))
        if not hot and h < 5 and 45 < area < 220 and hsh(el['id'], 4) < .3:
            # a room on the roof, in one corner, as old houses here grew: half the house's size, 2.8 m
            Pu = P[0] + (P - P[0])*.55; qu = np.round(Pu).astype(int)
            recs.append(struct.pack('<BHHBB', len(qu), 28, int(round((gr + h/EX)*10)), 0, int(fade*255)) + np.asarray(qu, '<i2').tobytes())
            UPPER.append((Pu, gr, h))
        elif not hot and area < 240 and hsh(el['id'], 3) < .38: dome(P, gr, h, el['id'] % 7)
# the hamlets: a dozen or so small houses each round its path's head, one storey (a few two), half of them domed
for hi, (c, face) in enumerate(HAM):
    U = np.array([math.sin(face), math.cos(face)]); W = np.array([U[1], -U[0]]); put = []
    for n in range(200):
        if len(put) >= 9 + hi % 3 * 3: break
        p = c + rng.normal(0, 26, 2)
        if any(np.hypot(*(p - q)) < 11 for q in put) or PT.query(p)[0] < 6: continue
        a = face + rng.uniform(-.35, .35); u = np.array([math.sin(a), math.cos(a)]); w = np.array([u[1], -u[0]])
        lx, ly = rng.uniform(2.6, 4.6), rng.uniform(2.2, 3.8)
        P = np.array([p + sx*lx*w + sy*ly*u for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        e = np.concatenate([np.linspace(P[i], P[(i+1) % 4], 4) for i in range(4)])
        gr = float(th(e[:, 0], e[:, 1]).min()); h = 3.2 + rng.uniform(0, 1.2) if rng.random() < .8 else 5.4 + rng.uniform(0, 1)
        q = np.round(P).astype(int)
        recs.append(struct.pack('<BHHBB', 4, int(h*10), int(round(gr*10)), 0, 255) + np.asarray(q, '<i2').tobytes())
        if rng.random() < .5: dome(np.vstack([P, P[:1]]), gr, h, n % 7)
        put.append(p)
open(f'{OUT}/bethlehem.bin', 'wb').write(struct.pack('<I', len(recs)) + b''.join(recs))
print('buildings', len(recs), os.path.getsize(f'{OUT}/bethlehem.bin')//1024, 'KB')
WA = np.array([w[0] for w in walls]); WB = np.array([w[1] for w in walls])

def ray(o, d, far=6.0):                                   # how far from o, along d, the nearest wall is
    e = WB - WA; den = d[0]*e[:, 1] - d[1]*e[:, 0]; w = WA - o
    with np.errstate(divide='ignore', invalid='ignore'):
        s = (w[:, 0]*e[:, 1] - w[:, 1]*e[:, 0])/den; u = (w[:, 0]*d[1] - w[:, 1]*d[0])/den
    ok = (np.abs(den) > 1e-9) & (s > 0) & (u >= 0) & (u <= 1)
    return min(float(s[ok].min()) if ok.any() else far, far)

V = {k: [] for k in ('edges', 'paving', 'wires', 'glow', 'lanterns', 'bulbs', 'windows', 'trail', 'torches', 'detail')}
def vert(batch, x, y, dz=0.0, order=0.0, k=1.0, ground=None):
    g = float(th(x, y)) if ground is None else ground
    V[batch].append((int(round(x*10)), int(round(y*10)), int(round(g*10)), int(round(dz*10)), int(round(min(max(order, 0), 1)*255)), int(round(min(max(k, 0), 1)*255))))
def cut(batch):                                           # line strips: a dark step ends one and starts the next
    if V[batch]: V[batch] += [V[batch][-1][:5] + (0,), None]
def strip(batch, pts, **kw):
    cut(batch); i0 = len(V[batch]) - 1
    for p in pts: vert(batch, *p, **kw)
    if i0 >= 0: V[batch][i0] = V[batch][i0 + 1][:5] + (0,)

# ---- the streets' edges, faint, draped on the town's ground; a street's edge stops where it meets another street
HALF = {'secondary': 4.5, 'tertiary': 4.0, 'unclassified': 3.5, 'residential': 3.0, 'living_street': 2.6, 'pedestrian': 2.6}
ways = [(np.array([loc(q) for q in e['geometry']]), HALF[e['tags']['highway']]) for e in streets
        if e['type'] == 'way' and e['tags'].get('highway') in HALF and e['tags'].get('area') != 'yes']
ways = [(P, w) for P, w in ways if CORE.query(P)[0].min() < 170]
CA = np.concatenate([P[:-1] for P, _ in ways]); CB = np.concatenate([P[1:] for P, _ in ways])
CW = np.concatenate([[w]*(len(P) - 1) for P, w in ways]); CI = np.concatenate([[i]*(len(P) - 1) for i, (P, _) in enumerate(ways)])
def in_street(p, own):                                    # inside another street's corridor, or on the square
    ab = CB - CA; t = np.clip(((p[:, None] - CA)*ab).sum(-1)/((ab*ab).sum(-1) + 1e-12), 0, 1)
    d = np.hypot(*np.moveaxis(p[:, None] - CA - t[..., None]*ab, -1, 0))
    return ((d < CW - .3) & (CI != own)).any(1) | np.any([inside(p, s) for s in SQ], 0)
for i, (P, w) in enumerate(ways):
    Q, T, _ = resample(P, 8.0); N = np.stack([-T[:, 1], T[:, 0]], -1)
    for side in (1, -1):
        E = Q + side*w*N; keep = ~in_street(E, i)
        fade = 1 - np.clip((CORE.query(E)[0] - 110)/60, 0, 1)**2   # the old town's streets only
        run = []
        for j in range(len(E) + 1):
            if j < len(E) and keep[j] and fade[j] > .03: run.append(j); continue
            if len(run) > 1:
                cut('edges'); i0 = len(V['edges']) - 1
                for r in run: vert('edges', *E[r], k=fade[r])
                if i0 >= 0: V['edges'][i0] = V['edges'][i0 + 1][:5] + (0,)
            run = []
for s in SQ:                                               # the square's outline
    Q, _, _ = resample(s, 4.0)
    strip('edges', Q, k=1)

# ---- Manger Square's paving: flagstone joints every 2.4 m along the square's axes, brighter round the stable
MG = np.array(meta['pins']['manger'][:2]) - B
dS = np.diff(next(s for s in SQ if inside(MG[None], s)[0]), axis=0); ax = dS[np.argmax(np.hypot(*dS.T))]   # its longest side
U = ax/np.hypot(*ax); U = U if U[0] > 0 else -U; W = np.array([-U[1], U[0]])
def clip(o, d, poly):                                     # the parts of the line o + s d inside poly
    a, b = poly[:-1], poly[1:]; e = b - a; den = d[0]*e[:, 1] - d[1]*e[:, 0]; w = a - o
    with np.errstate(divide='ignore', invalid='ignore'):
        s = (w[:, 0]*e[:, 1] - w[:, 1]*e[:, 0])/den; u = (w[:, 0]*d[1] - w[:, 1]*d[0])/den
    s = np.sort(s[(np.abs(den) > 1e-9) & (u >= 0) & (u < 1)])
    return [(s[i], s[i+1]) for i in range(0, len(s) - 1, 2)]
for poly in SQ:
    for a, b in ((U, W), (W, U)):
        c = (poly - MG) @ b
        for off in np.arange(np.floor(c.min()/2.4)*2.4, c.max(), 2.4):
            o = MG + b*off
            for s0, s1 in clip(o, a, poly):
                cut('paving'); i0 = len(V['paving']) - 1
                for s in np.arange(s0, s1, 3.0).tolist() + [s1]:
                    p = o + a*s; r = np.hypot(*(p - MG - W*4))
                    vert('paving', *p, k=.28 + .72*math.exp(-(r/16)**2), ground=G0)
                if i0 >= 0: V['paving'][i0] = V['paving'][i0 + 1][:5] + (0,)

# ---- the way's lights
Q, T, S = resample(C, 1.0); N = np.stack([-T[:, 1], T[:, 0]], -1); LW = S[-1]
lft = np.array([ray(p, n) for p, n in zip(Q, N)]); rgt = np.array([ray(p, -n) for p, n in zip(Q, N)])
lft, rgt = (np.minimum(uniform_filter1d(v, 5), v + .5) for v in (lft, rgt))   # a wall gap a step wide is no gap
print('the way', round(LW), 'm, street width median', round(float(np.median(np.minimum(lft, 4) + np.minimum(rgt, 4))), 1), 'm')
at = lambda s: int(min(round(s), len(Q) - 1))
lamps = {1: [], -1: []}
for side, cl in ((1, lft), (-1, rgt)):                     # a lantern every 12 m on each wall, the sides staggered by 6
    for s in np.arange(4 if side > 0 else 10, LW - 3, 12.0):
        j = at(s); off = max(min(cl[j], 3.6) - .3, .6)
        p = Q[j] + side*off*N[j]; lamps[side].append(p)
        vert('lanterns', *p, dz=3.4, order=s/LW, k=1, ground=float(th(*Q[j])))
for s in np.arange(8, LW - 6, 10.0):                       # strings of lights across it, wall to wall, every 10 m
    j = at(s); a = Q[j] + max(min(lft[j], 4.2) - .2, .8)*N[j]; b = Q[j] - max(min(rgt[j], 4.2) - .2, .8)*N[j]; g = float(th(*Q[j]))
    n = max(int(np.hypot(*(b - a))/.35), 4); cut('wires'); i0 = len(V['wires']) - 1
    for i in range(n + 1):
        u = i/n; p = a + (b - a)*u; z = 5.6 - .7*4*u*(1 - u)
        vert('bulbs', *p, dz=z, order=s/LW, k=.75 + .25*((i*7) % 3 == 0), ground=g)
        vert('wires', *p, dz=z, k=1, ground=g)
    if i0 >= 0: V['wires'][i0] = V['wires'][i0 + 1][:5] + (0,)
pool = {k: np.array(v) for k, v in lamps.items()}
for j in range(0, len(Q) - 2, 2):                          # each lantern's pool of light on the street, from its wall
    tri = []
    for jj in (j, j + 2):
        g = float(th(*Q[jj])); kl, kr = (min(np.exp(-(np.hypot(*(pool[sd] - Q[jj]).T)/2.6)**2).sum(), 1) for sd in (1, -1))
        tri.append([(Q[jj] + min(lft[jj], 3.8)*N[jj], kl, g), (Q[jj], .3*(kl + kr), g), (Q[jj] - min(rgt[jj], 3.8)*N[jj], kr, g)])
    for c in (0, 1):                                       # two quads across: wall to middle, middle to wall
        a0, a1, b0, b1 = tri[0][c], tri[0][c+1], tri[1][c], tri[1][c+1]
        for p, kk, g in (a0, a1, b1, a0, b1, b0): vert('glow', *p, dz=.1, order=S[j]/LW, k=kk, ground=g)
# windows over the way: on walls facing it within 7 m, a floor every 3.2 m, a pane every 3.2 m, one in three lit
rng = np.random.default_rng(3)
for (a, b, g, h) in walls:
    e = b - a; L = np.hypot(*e)
    if L < 3: continue
    m = (a + b)/2; n = np.array([e[1], -e[0]])/L         # outward, as the rings run anticlockwise
    d = np.hypot(*(Q - m).T); j = int(d.argmin())
    if d[j] > 7 or np.dot(Q[j] - m, n) < .5*d[j]: continue
    fl = max(1, int(round(h/3.2)))
    for u in np.arange(1.6, L - 1, 3.2):
        for f in range(fl):
            if rng.random() > .33: continue
            p = a + e*u/L + n*.4
            vert('windows', *p, dz=h*(f + .5)/fl, order=S[j]/LW, k=.6 + .4*rng.random(), ground=g)

# ---- the churches (old.bin, lowpoly's format in decimetres, metres from the Church on the map's axes, heights over the
# stable's ground as drawn, exaggeration 1.6): a hall with a pitched roof along its footprint's length and an apse at its
# east end, round-arched windows down its sides and a cross on its gable; bell towers where these churches have one. The
# basilica of the Nativity: a high nave over lower aisles, a transept with three apses, and the low narthex at the west with
# the small Door of Humility. Each stands on the lowest ground under it
Z0 = G0*EX
def frame(P, cap=None):                                   # middle, long axis (pointing east), across, half length, half width
    c = P[:-1].mean(0); w, v = np.linalg.eigh(np.cov((P[:-1] - c).T)); u = v[:, 1] if v[0, 1] >= 0 else -v[:, 1]
    x = np.array([u[1], -u[0]]); a = (P - c) @ u; b = (P - c) @ x; c = c + u*(a.max() + a.min())/2 + x*(b.max() + b.min())/2
    A, Bh = (a.max() - a.min())/2, (b.max() - b.min())/2
    if cap: A, Bh = min(A, cap[0]), min(Bh, cap[1])
    return c, u, x, A, Bh
def base(P):
    e = np.concatenate([np.linspace(P[i], P[i+1], int(np.hypot(*(P[i+1] - P[i]))//3) + 2) for i in range(len(P) - 1)])
    return float(th(e[:, 0], e[:, 1]).min())*EX - Z0
def at(c, u, x, s, t, z): return np.array([*(c + u*s + x*t), z])
def block(c, u, x, A, Bh, z0, z1, k=1.0):
    lp.hexa([at(c, u, x, sa*A, sb*Bh, z) for z in (z0, z1) for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1))], k)
def gable(c, u, x, A, Bh, z, rise, k=1.0):                # a pitched roof along u
    e = [at(c, u, x, -A, -Bh, z), at(c, u, x, A, -Bh, z), at(c, u, x, A, Bh, z), at(c, u, x, -A, Bh, z)]
    r = [at(c, u, x, -A, 0, z + rise), at(c, u, x, A, 0, z + rise)]
    lp.mesh(e + r, [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5)], [at(c, u, x, 0, 0, z + rise/3)]*4, k)
def apse(p, r, z0, z1, k=1.0):
    lp.loft([((p[0], p[1], z0), (r, 0, 0), (0, r, 0)), ((p[0], p[1], z1), (r, 0, 0), (0, r, 0))], 16, k, caps=(False, True), domes=(0, .45*r))
def cross(p, z, w, s=2.4):                                # w: the arms' direction
    lp.line([(*p, z), (*p, z + s)], [1, 1]); lp.line([(*(p - w*s*.3), z + s*.68), (*(p + w*s*.3), z + s*.68)], [1, 1])
def windows(c, u, x, A, Bh, z, h, n, k=.85):              # round-arched windows down both long sides
    for side in (-1, 1):
        for s in np.linspace(-A*.72, A*.72, n):
            m = c + u*s + x*side*(Bh + .08); r = .55
            q = [(-r, 0), (-r, h - r)] + [(-r*math.cos(t), h - r + r*math.sin(t)) for t in np.linspace(0, math.pi, 7)[1:-1]] + [(r, h - r), (r, 0), (-r, 0)]
            lp.line([(*(m + u*qx), z + qz) for qx, qz in q], [k]*len(q))
def tower(p, u, x, w, z0, H, spire=1.4):                  # a square bell tower: belfry arches near the top, a pyramid, a cross
    block(p, u, x, w/2, w/2, z0, H)
    top = [at(p, u, x, sa*w/2, sb*w/2, H) for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; ap = np.array([*p, H + spire*w])
    lp.mesh(top + [ap], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], [np.array([*p, H])]*4)
    for d, e in ((u, x), (-u, x), (x, u), (-x, u)):
        m = p + d*(w/2 + .06); r = w*.16; zb = H - 1.2 - 2.4
        q = [(-r, 0), (-r, 2.4 - r)] + [(-r*math.cos(t), 2.4 - r + r*math.sin(t)) for t in np.linspace(0, math.pi, 7)[1:-1]] + [(r, 2.4 - r), (r, 0), (-r, 0)]
        lp.line([(*(m + e*qx), zb + qz) for qx, qz in q], [1]*len(q))
    cross(p, H + spire*w, x)
def church(P, H, rise, cap=None, apse_r=.5, bell=None):
    c, u, x, A, Bh = frame(P, cap); z0 = base(P); zb = z0 - 3
    block(c, u, x, A, Bh, zb, z0 + H); gable(c, u, x, A, Bh, z0 + H, rise)
    apse(c + u*A, apse_r*Bh, zb, z0 + .72*H)
    windows(c, u, x, A, Bh, z0 + H*.42, min(2.8, H*.32), max(2, int(A/3)))
    cross(c - u*A, z0 + H + rise, x); cross(c + u*A, z0 + H + rise, x, 1.8)
    if bell: tower(c + u*A*bell[0] + x*Bh*bell[1], u, x, bell[2], zb, z0 + bell[3])
    return c, u, x, A, Bh, z0
lp.XF[:] = [0, 0, 0]
# the basilica: nave 12 m high over aisles of 7.5, a transept at its east end with an apse at each end, the narthex
c, u, x, A, Bh = frame(CH['nativity']); z0 = base(CH['nativity']); zb = z0 - 3
nA, tA = A*.82, A*.2                                      # the nave (west part) and the transept's half depth
nc = c - u*(A - nA)
block(nc, u, x, nA, Bh*.36, zb, z0 + 12); gable(nc, u, x, nA, Bh*.36, z0 + 12, 4.2)
for sd in (-1, 1): block(nc + x*sd*Bh*.62, u, x, nA*.86, Bh*.26, zb, z0 + 7.5)
tc = c + u*(A - tA); block(tc, u, x, tA, Bh*.98, zb, z0 + 12); gable(tc, x, -u, Bh*.98, tA, z0 + 12, 4.2)
for p in (c + u*A, tc + x*Bh*.98, tc - x*Bh*.98): apse(p, tA*.62, zb, z0 + 9)
windows(nc, u, x, nA, Bh*.36, z0 + 8.6, 2.4, 6)
narthex = nc - u*nA*.9; block(narthex, u, x, A*.09, Bh*.4, zb, z0 + 9.5)
d = narthex - u*(A*.09 + .08); lp.line([(*(d + x*.4), z0), (*(d + x*.4), z0 + 1.2), (*(d - x*.4), z0 + 1.2), (*(d - x*.4), z0)], [1]*4)   # the Door of Humility
cross(nc - u*nA, z0 + 16.2, x); cross(tc, z0 + 16.2, u)
# Saint Catherine's, alongside to the north, with its bell tower; the Milk Grotto's chapel; the Syriac Orthodox church of the
# Virgin Mary; the Lutheran Christmas Church and its tall tower on Paul VI Street; the Sacred Heart; the Greek Catholic church
church(CH['catherine'], 11, 4.5, bell=(-.75, -1.25, 5.5, 26))
church(CH['milk'], 7.5, 3.2, cap=(11, 5.5))
church(CH['syriac'], 8.5, 3.4)
c, u, x, A, Bh = frame(CH['lutheran']); wnear = min((1, -1), key=lambda sd: CORE.query(c + u*sd*A)[0])
church(CH['lutheran'], 10, 4, cap=(A, Bh*.7), bell=(wnear*1.05, 0, 5.2, 34))
church(CH['sacred'], 10, 4.2)
church(CH['melkite'], 8, 3.4, cap=(9, 6))
c, u, x, A, Bh = frame(CH['tower']); tower(c, u, x, 3.2, base(CH['tower']) - 3, base(CH['tower']) + 18, 1.6)
lp.write(f'{OUT}/old.bin', unit=10)


# the hamlets' paths (and the kings'): a faint trodden line, and a torch every 24 m on alternate sides
for P in PATHS + [KP]:
    Q5, T5, S5 = resample(P, 3.0); N5 = np.stack([-T5[:, 1], T5[:, 0]], -1)
    strip('trail', Q5, dz=.1, k=.55)
    for i, s in enumerate(np.arange(8, S5[-1] - 4, 24.0)):
        j = int(round(s/3)); vert('torches', *(Q5[j] + (1.7 if i % 2 else -1.7)*N5[j]), dz=1.9, k=.75 + .25*(i % 3 == 0))
# ---- the old town's houses in Bethlehem's way of building: a parapet's rim round each flat roof, an arched door in its
# longest wall, and small arched windows (a second row on two storeys), drawn on the walls as the edges are
def outline(pts, g):                                      # a line strip of (x, y, height) on ground g, off the dark
    cut('detail'); i0 = len(V['detail']) - 1
    for x, y, z in pts: vert('detail', x, y, dz=z, k=.8, ground=g)
    if i0 >= 0: V['detail'][i0] = V['detail'][i0 + 1][:5] + (0,)
def arch(m, u, n, w, z0, hh, g, closed):                  # an opening w wide, hh high to its round top, from z0
    r = w/2; q = [(-r, z0), (-r, z0 + hh - r)] + [(-r*math.cos(t), z0 + hh - r + r*math.sin(t)) for t in np.linspace(0, math.pi, 5)[1:-1]] + [(r, z0 + hh - r), (r, z0)]
    outline([(*(m + u*x + n*.1), z) for x, z in q + ([q[0]] if closed else [])], g)
for hi, (P, g, h) in enumerate(HOUSES):
    c = P.mean(0); k = len(P)
    rim = [v + (c - v)/max(np.hypot(*(c - v)), 1e-6)*.35 for v in P]
    outline([(*v, h + .04) for v in rim + rim[:1]], g)
    L = [np.hypot(*(P[(i+1) % k] - P[i])) for i in range(k)]; j = int(np.argmax(L))
    a, b = P[j], P[(j+1) % k]; u = (b - a)/L[j]; n = np.array([u[1], -u[0]])
    if L[j] > 8 and hi % 5 == 0:                          # an arcade of three arches along the front (a riwaq)
        for x in (-2.1, 0, 2.1): arch((a + b)/2 + u*x, u, n, 1.6, 0, 2.8, g, False)
        L[j] = 0
    elif L[j] > 6 and hi % 4 == 1:                        # stairs up the wall to the roof, outside
        outline([(*(a + u*(.6 + .45*m) + n*.12), min(.3*(m + 1), h)) for m in range(int(h/.3))] + [(*(a + u*(.6 + .45*int(h/.3)) + n*.12), 0)], g)
    for i in [j] + [i for i in np.argsort(L)[::-1][1:3]]:
        a, b = P[i], P[(i+1) % k]; u = (b - a)/max(L[i], 1e-6); n = np.array([u[1], -u[0]])
        if i == j and L[i] > 2.6: arch((a + b)/2 + u*(L[i]*.18), u, n, 1.1, 0, 2.2, g, False)   # the door, off the middle
        if L[i] > 3.4:
            for z0 in (1.25, 4.0) if h > 5.2 and i == j else (1.25,):
                arch((a + b)/2 - u*(L[i]*.22 if i == j else 0), u, n, .6, z0, 1.05, g, True)
for P, g, h in UPPER:                                     # the rooms on the roofs: a rim, a window
    c = P.mean(0); rim = [v + (c - v)/max(np.hypot(*(c - v)), 1e-6)*.3 for v in P]
    outline([(*v, h + 2.84) for v in rim + rim[:1]], g)
    k = len(P); L = [np.hypot(*(P[(i+1) % k] - P[i])) for i in range(k)]; i = int(np.argmax(L))
    a, b = P[i], P[(i+1) % k]; u = (b - a)/L[i]; n = np.array([u[1], -u[0]])
    if L[i] > 2.4: arch((a + b)/2, u, n, .6, h + 1.0, 1.1, g, True)
# ---- the old town's houses seen close from the way (within 70 m of it or of the square), modelled as Bethlehem builds:
# stone walls rising into a parapet above the flat roof; most roofs carried on shallow domes, one over each room (a row of
# them down a long house), with a finial; some houses with a room on the roof (domed or not); a cornice under the parapet;
# arched doors with their reveal, arched windows (a second row on two storeys); an arcade along some fronts; outside stairs
# up some walls, built as a sloping mass with its steps. houses.bin: u32 n, then n chunks [u32 length, a lowpoly mesh in
# decimetres as old.bin] (each under 65536 vertices); the domes are domes.bin's, the openings, cornices and steps town.bin's
def earcut(P):                                            # triangles over a ring (anticlockwise), by clipping ears
    def cr(o, a, b): return (a[0] - o[0])*(b[1] - o[1]) - (a[1] - o[1])*(b[0] - o[0])
    idx, tris = list(range(len(P))), []
    while len(idx) > 3:
        n = len(idx)
        for k in range(n):
            i0, i1, i2 = idx[k - 1], idx[k], idx[(k + 1) % n]; a, b, c = P[i0], P[i1], P[i2]
            if cr(a, b, c) <= 1e-9: continue
            if any(cr(a, b, P[j]) >= 0 and cr(b, c, P[j]) >= 0 and cr(c, a, P[j]) >= 0 for j in idx if j not in (i0, i1, i2)): continue
            tris.append((i0, i1, i2)); idx.pop(k); break
        else:
            tris += [(idx[0], idx[j], idx[j + 1]) for j in range(1, len(idx) - 1)]; idx = []
    if len(idx) == 3: tris.append(tuple(idx))
    return tris
def prism(P, z0, z1, cap):                                # walls from z0 to z1 (their tops a parapet), the roof at cap
    k = len(P); pts = [(*p, z0) for p in P] + [(*p, z1) for p in P] + [(*p, cap) for p in P]
    faces, refs = [], []
    for i in range(k):
        a, b = P[i], P[(i + 1) % k]; e = b - a; L = np.hypot(*e) or 1; n = np.array([e[1], -e[0]])/L
        faces.append((i, (i + 1) % k, k + (i + 1) % k, k + i)); refs.append(np.array([*((a + b)/2 - n*.5), (z0 + z1)/2]))
    for t in earcut(P): faces.append((2*k + t[0], 2*k + t[1], 2*k + t[2])); refs.append(np.array([*P[t[0]], cap - 1]))
    lp.mesh(pts, faces, refs)
HB = [0.0, 0.0]                                          # the house being built: its ground (true) and base as drawn
def hdome(c, r, z, fin=True): DOMES.append((*c, z, r))
def opening(m, u, n, w, z0, hh, closed, reveal=False):
    for d in ((0, .1) if reveal else (0,)):
        r = w/2 - d; q = [(-r, 0), (-r, hh - w/2)] + [(-r*math.cos(t), hh - w/2 + r*math.sin(t)) for t in np.linspace(0, math.pi, 5)[1:-1]] + [(r, hh - w/2), (r, 0)]
        if closed: q.append(q[0])
        outline([(*(m + u*x + n*.08), z0 - HB[1] + z) for x, z in q], HB[0])
def ring(P, z, out=.05):
    c = P.mean(0); Q = [v + (v - c)/max(np.hypot(*(v - c)), 1e-6)*out for v in P]
    outline([(*v, z - HB[1]) for v in Q + Q[:1]], HB[0])
def bays(P, z, h0):                                       # domes in a row down the house, one per room
    c, u, x, A, Bh = frame(np.vstack([P, P[:1]])); Pc = np.vstack([P, P[:1]])
    n = max(1, int(round(A/Bh))) if A > 1.5*Bh else 1
    for i in range(n):
        bc = c + u*((i + .5)*2*A/n - A)
        if not inside(bc[None], Pc)[0]: continue
        r = min(.85*dist(bc[None], Pc)[0], .85*Bh, .85*A/n, 3.6)
        if r >= 1.3: hdome(bc, r, z, fin=hsh(h0, i + 7) < .6)
chunks = []; lp.XF[:] = [0, 0, 0]
for P, gr, h, hid in NEAR:
    z0 = gr*EX - Z0; zt = z0 + h; kind = hsh(hid, 5); k = len(P); HB[:] = [gr, z0]
    up = kind > .76 and h < 5 and len(P) >= 4
    par = .35 if kind < .5 else .65
    prism(P, z0 - 2, zt + par, zt); ring(P, zt - .3)                 # the house, its parapet, a cornice
    if kind < .5: bays(P, zt, hid)
    L = [np.hypot(*(P[(i + 1) % k] - P[i])) for i in range(k)]; j = int(np.argmax(L))
    a, b = P[j], P[(j + 1) % k]; u = (b - a)/L[j]; n = np.array([u[1], -u[0]])
    if L[j] > 8.5 and hsh(hid, 8) < .22:                   # an arcade of three arches along its front
        for xo in (-2.2, 0, 2.2): opening((a + b)/2 + u*xo, u, n, 1.8, z0, 3.0, False)
    else:
        if L[j] > 2.6: opening((a + b)/2 + u*L[j]*.2, u, n, 1.2, z0, 2.3, False, reveal=True)   # the door
        if L[j] > 4.2: opening((a + b)/2 - u*L[j]*.18, u, n, .65, z0 + 1.3, 1.15, True)
    if h > 5.2 and L[j] > 3.4:
        for xo in ((-.2, .2) if L[j] > 7 else (0,)): opening((a + b)/2 + u*L[j]*xo, u, n, .65, z0 + 3.9, 1.15, True)
    for i in [int(i) for i in np.argsort(L)[::-1][1:3]]:  # a window in the next walls
        if L[i] > 3.4:
            a2, b2 = P[i], P[(i + 1) % k]; u2 = (b2 - a2)/L[i]; n2 = np.array([u2[1], -u2[0]])
            opening((a2 + b2)/2, u2, n2, .65, z0 + 1.3, 1.15, True)
    if not up and L[j] > 7 and hsh(hid, 9) < .3:           # stairs up the end of the front, outside
        s0, s1 = L[j] - .5 - min(h*1.1, L[j]*.6), L[j] - .5
        A0, A1 = a + u*s0, a + u*s1; B0, B1 = A0 + n*1.0, A1 + n*1.0
        lp.mesh([(*A0, z0), (*A1, z0), (*A1, zt), (*B0, z0), (*B1, z0), (*B1, zt)], [(0, 2, 5, 3), (3, 4, 5), (1, 2, 5, 4)],
                [np.array([*((A0 + A1)/2 - n*.2), z0])]*3)
        dl = .32/h; outline([q for f in np.arange(0, 1 - 1e-6, dl) for q in ((*(A0 + (A1 - A0)*f + n*1.02), h*f), (*(A0 + (A1 - A0)*f + n*1.02), h*min(f + dl, 1)))], gr)   # its steps
    if up:                                                 # a room on the roof, in a corner
        Pu = P[0] + (P - P[0])*.55; prism(Pu, zt - .1, zt + 2.8 + .5, zt + 2.8); ring(Pu, zt + 2.5)
        Lu = [np.hypot(*(Pu[(i + 1) % k] - Pu[i])) for i in range(k)]; i = int(np.argmax(Lu))
        if Lu[i] > 2.4:
            a2, b2 = Pu[i], Pu[(i + 1) % k]; u2 = (b2 - a2)/Lu[i]; opening((a2 + b2)/2, u2, np.array([u2[1], -u2[0]]), .65, zt + 1.0, 1.15, True)
        if hsh(hid, 6) < .5: bays(Pu, zt + 2.8, hid + 1)
    if len(lp.V) > 60000: chunks.append(lp.pack(10))
if lp.V: chunks.append(lp.pack(10))
lp.XF[:] = [0, 0, 0]
lp.loft([((0, 0, -.05), (1, 0, 0), (0, 1, 0))] + [((0, 0, .5*math.sin(f)), (math.cos(f), 0, 0), (0, math.cos(f), 0)) for f in (0, .5, .95, 1.3)], 14,
        caps=(False, True), domes=(0, .5*(1 - math.sin(1.3))))
lp.line([(0, 0, .5), (0, 0, .68)], [1, 1])
lp.write(f'{OUT}/dome.bin')
open(f'{OUT}/domes.bin', 'wb').write(struct.pack('<I', len(DOMES)) + np.array(DOMES, '<f4').tobytes())
print('domes', len(DOMES))
open(f'{OUT}/houses.bin', 'wb').write(struct.pack('<I', len(chunks)) + b''.join(struct.pack('<I', len(c)) + c for c in chunks))
print('houses modelled', len(NEAR), 'in', len(chunks), 'chunks', os.path.getsize(f'{OUT}/houses.bin')//1024, 'KB')
prim = {'edges': 3, 'paving': 3, 'wires': 3, 'glow': 2, 'lanterns': 1, 'bulbs': 1, 'windows': 1, 'trail': 3, 'torches': 1, 'detail': 3}
order = ['edges', 'paving', 'wires', 'glow', 'lanterns', 'bulbs', 'windows', 'trail', 'torches', 'detail']
head = struct.pack('<I', len(order)) + b''.join(struct.pack('<II', prim[k], len(V[k])) for k in order)
body = b''.join(struct.pack('<hhHHBB', *v) for k in order for v in V[k])
open(f'{OUT}/town.bin', 'wb').write(head + body)
print('town.bin', {k: len(V[k]) for k in order}, os.path.getsize(f'{OUT}/town.bin')//1024, 'KB')


# ---- meta: the town map and the way (every 10 m, metres from the Church, with its ground)
Q10, _, _ = resample(C, 10.0)
meta['town'] = {'e0': e0t, 'n0': n0t, 'step': ST, 'cols': NT, 'rows': NT, 'hoff': 500}
meta['way'] = [[round(float(x), 1), round(float(y), 1), round(float(th(x, y)), 1)] for x, y in Q10]
gp = lambda P: [[round(float(x), 1), round(float(y), 1), round(float(th(x, y)), 1)] for x, y in P]   # every 5 m
meta['paths'] = [gp(P) for P in PATHS]; meta['kings'] = gp(KP)
json.dump(meta, open(f'{OUT}/xmeta.json', 'w'), separators=(',', ':'))
print('way', len(meta['way']), 'points')
