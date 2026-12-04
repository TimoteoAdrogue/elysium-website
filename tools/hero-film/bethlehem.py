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
#                  streets' edges, the square's paving, the light strings' wires, light on the street, lanterns, bulbs, windows
#   xmeta.json     + 'town' (the map's grid) and 'way' (Star Street to Manger Square, [x, y, ground] every 10 m: the camera's)
# The way is Star Street (OSM 'Star', the pilgrims' route to the Church of the Nativity, by which the Christmas procession
# comes to Manger Square) from its north end down to the square: lanterns on the walls on both sides, strings of lights
# across it, pools of light on the paving; and a few windows over the street are lit.
# Inputs: osm/bethlehem-buildings.json (see xmas.py), osm/bethlehem-streets.json (Overpass, (31.6985,35.1985,31.7105,35.2160):
#         way["highway"]; way["place"="square"]; way["area:highway"]; relation["place"="square"]; out tags geom;)
import numpy as np, json, os, math, struct, re
from PIL import Image
from scipy.ndimage import map_coordinates, uniform_filter1d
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

# ---- buildings round Manger Square, as city.bin
num = lambda v: float(m.group()) if (m := re.match(r'[\d.]+', str(v).replace(',', '.'))) else 0.0
recs, walls = [], []                                       # walls: (a, b, ground, height) for the windows
for el in json.load(open(f'{D}/osm/bethlehem-buildings.json'))['elements']:
    tg = el.get('tags', {})
    rings = [el['geometry']] if el['type'] == 'way' else [m['geometry'] for m in el.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
    hot = tg.get('name:en') == 'Church of the Nativity'
    # most houses carry no height: two to three and a half storeys, by the building's id (the basilica's nave about 13 m)
    h = num(tg.get('height', '')) or 3.2*num(tg.get('building:levels', '')) or (13.0 if hot else 6.4 + 4.8*(el['id']*2654435761 % 1000)/1000)
    h = min(max(h, 4.0), 60.0)
    for g in rings:
        P = np.array([loc(q) for q in g])
        if len(P) < 4: continue
        P = approximate_polygon(P, 1.0)
        if len(P) < 4 or np.hypot(*(P.max(0) - P.min(0))) < 9: continue
        if 0.5*np.sum(P[:-1, 0]*P[1:, 1] - P[1:, 0]*P[:-1, 1]) < 0: P = P[::-1]
        rc = float(np.hypot(*P[:-1].mean(0)))
        fade = 1 - min(max((rc - 1100)/500, 0), 1)**2      # the town fades out in a circle
        if fade <= .04 or len(P) > 256: continue
        e = np.concatenate([np.linspace(P[i], P[i+1], int(np.hypot(*(P[i+1] - P[i]))//4) + 2) for i in range(len(P) - 1)])
        gr = float(th(e[:, 0], e[:, 1]).min())               # on its lowest ground: walls go down into the slope, never float
        P = P[:-1]; q = np.round(P).astype(int)
        recs.append(struct.pack('<BHHBB', len(q), int(h*10), int(round(gr*10)), 1 if hot else 0, int(fade*255)) + np.asarray(q, '<i2').tobytes())
        walls += [(P[i], P[(i+1) % len(P)], gr, h) for i in range(len(P))]
open(f'{OUT}/bethlehem.bin', 'wb').write(struct.pack('<I', len(recs)) + b''.join(recs))
print('buildings', len(recs), os.path.getsize(f'{OUT}/bethlehem.bin')//1024, 'KB')
WA = np.array([w[0] for w in walls]); WB = np.array([w[1] for w in walls])

def ray(o, d, far=6.0):                                   # how far from o, along d, the nearest wall is
    e = WB - WA; den = d[0]*e[:, 1] - d[1]*e[:, 0]; w = WA - o
    with np.errstate(divide='ignore', invalid='ignore'):
        s = (w[:, 0]*e[:, 1] - w[:, 1]*e[:, 0])/den; u = (w[:, 0]*d[1] - w[:, 1]*d[0])/den
    ok = (np.abs(den) > 1e-9) & (s > 0) & (u >= 0) & (u <= 1)
    return min(float(s[ok].min()) if ok.any() else far, far)

def resample(P, step):                                    # a polyline every step metres: points, unit tangents, distances
    L = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(P, axis=0).T))])
    s = np.linspace(0, L[-1], max(int(round(L[-1]/step)), 1) + 1)
    Q = np.stack([np.interp(s, L, P[:, 0]), np.interp(s, L, P[:, 1])], -1)
    T = np.gradient(Q, axis=0); T /= np.hypot(*T.T)[:, None] + 1e-12
    return Q, T, s

V = {k: [] for k in ('edges', 'paving', 'wires', 'glow', 'lanterns', 'bulbs', 'windows')}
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
ways = [(P, w) for P, w in ways if np.hypot(*P.T).min() < 1100]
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
        fade = 1 - np.clip((np.hypot(*E.T) - 700)/400, 0, 1)**2   # out to 1.1 km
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

# ---- the way: Star Street from its north end to Manger Square (OSM ways, in order)
byid = {e['id']: e for e in streets}
WAY = [37140283, 339905694, 606809912, 606809909, 426134631, 37140155]
assert all(byid[i]['tags'].get('name:en') in ('Star', 'Paul VI') for i in WAY)
C = [np.array([loc(q) for q in byid[i]['geometry']]) for i in WAY]
C = np.concatenate([c[1:] if j and np.hypot(*(c[0] - C[j-1][-1])) < .5 else c for j, c in enumerate(C)])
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

prim = {'edges': 3, 'paving': 3, 'wires': 3, 'glow': 2, 'lanterns': 1, 'bulbs': 1, 'windows': 1}
order = ['edges', 'paving', 'wires', 'glow', 'lanterns', 'bulbs', 'windows']
head = struct.pack('<I', len(order)) + b''.join(struct.pack('<II', prim[k], len(V[k])) for k in order)
body = b''.join(struct.pack('<hhHHBB', *v) for k in order for v in V[k])
open(f'{OUT}/town.bin', 'wb').write(head + body)
print('town.bin', {k: len(V[k]) for k in order}, os.path.getsize(f'{OUT}/town.bin')//1024, 'KB')

# ---- meta: the town map and the way (every 10 m, metres from the Church, with its ground)
Q10, _, _ = resample(C, 10.0)
meta['town'] = {'e0': e0t, 'n0': n0t, 'step': ST, 'cols': NT, 'rows': NT, 'hoff': 500}
meta['way'] = [[round(float(x), 1), round(float(y), 1), round(float(th(x, y)), 1)] for x, y in Q10]
json.dump(meta, open(f'{OUT}/xmeta.json', 'w'), separators=(',', ':'))
print('way', len(meta['way']), 'points')
