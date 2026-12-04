# Christmas flight data (assets/hero3d/xmas/): Geneva -> Zürich -> Bethlehem. Same scene frame as the Swiss data
# (metres east/north of 7.4 E, 46.6 N, equirectangular), so the Swiss film and the long flight share one map.
#   wide.png        the Alps to the Levant (2 E..44 E, 27 N..50 N), 2 km grid, R = height / 25.6 m, B = sea;
#                   mip atlas: level 0 on the left, levels 1..3 stacked on the right (the shader samples by line spacing)
#   patch.png       Bethlehem and the Judean hills, 61 x 61 km, 120 m grid, R/G = (height + 500 m) in dm, B = Dead Sea; same atlas
#   (bethlehem.bin, town.png, town.bin and xmeta's 'town' and 'way': bethlehem.py, which must run after this)
#   zurich.bin      OpenStreetMap buildings of central Zürich (both banks of the Limmat, the station, ETH), city.bin's
#                   format, metres from xmeta.zurich; ground from dem.npz; the minsters' towers from their building:parts
#   xmeta.json      grids, the route's end, Zürich's origin, pin anchors (manger: where nativity.py's stable stands)
# Inputs (see README): tiles6/ (Terrarium z6, x 32-39, y 21-27), tiles-bth/ (z10, x 611-613, y 415-417),
#                      dem.npz,
#                      osm/zurich-buildings.json (Overpass: way + relation["building"](47.355,8.505,47.395,8.560); out tags geom;)
#                      osm/zurich-extra.json (relation["building"](same box); out geom; way["building:part"](47.362,8.535,47.385,8.552); out tags geom;)
#                      the first file's relations come without members, so they are read from the second
import numpy as np, json, os, math, struct, re
from PIL import Image
from scipy.ndimage import map_coordinates, label
from skimage.measure import approximate_polygon
D = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(D, '..', '..', 'assets', 'hero3d', 'xmas'); os.makedirs(OUT, exist_ok=True)
LON0, LAT0 = 7.4, 46.6
KX, KY = 111320*math.cos(math.radians(LAT0)), 110574.0
en = lambda lon, lat: np.array([(lon-LON0)*KX, (lat-LAT0)*KY])
ll = lambda e, n: (LON0+e/KX, LAT0+n/KY)

def mosaic(folder, z, xs, ys):
    rows = []
    for y in ys:
        row = []
        for x in xs:
            a = np.asarray(Image.open(f'{D}/{folder}/{z}_{x}_{y}.png').convert('RGB')).astype(np.float64)
            row.append(a[..., 0]*256 + a[..., 1] + a[..., 2]/256 - 32768)
        rows.append(np.hstack(row))
    return np.vstack(rows)

def sampler(M, z, x0, y0):
    n = 256 * 2**z
    def at(lon, lat):                                     # bilinear, Web Mercator pixel centres
        X = (lon+180)/360*n - x0*256 - .5
        la = np.radians(lat); Y = (1 - np.log(np.tan(la) + 1/np.cos(la))/math.pi)/2*n - y0*256 - .5
        return map_coordinates(M, [Y, X], order=1, mode='nearest')
    return at

def grid(e0, n0, step, cols, rows):                       # row 0 = south, as the scene's N grows
    E = e0 + step*np.arange(cols); N = n0 + step*np.arange(rows)
    EE, NN = np.meshgrid(E, N)
    return ll(EE, NN)

def mips(h, water, levels=4):
    out = [(h, water)]
    for _ in range(levels-1):
        h, w = out[-1]
        r, c = h.shape[0]//2*2, h.shape[1]//2*2
        hh = h[:r, :c].reshape(r//2, 2, c//2, 2).mean((1, 3))
        ww = w[:r, :c].reshape(r//2, 2, c//2, 2).mean((1, 3)) > .5
        out.append((hh, ww))
    return out

def atlas(levels, enc):                                   # level 0 left; 1..n stacked on the right; image row 0 = north
    h0 = levels[0][0]; R, C = h0.shape
    A = np.zeros((R, C + C//2, 3), np.uint8)
    A[:, :C] = enc(*levels[0])[::-1]
    y = 0
    for h, w in levels[1:]:
        img = enc(h, w)[::-1]; A[y:y+img.shape[0], C:C+img.shape[1]] = img; y += img.shape[0]
    return A

# ---- wide: the flight's continent
STEP_W = 2000.0
e0w, n0w = float(en(2, 0)[0]), float(en(0, 27)[1])
cols_w, rows_w = 1616, 1280
Mw = mosaic('tiles6', 6, range(32, 40), range(21, 28))
lon, lat = grid(e0w, n0w, STEP_W, cols_w, rows_w)
Hw = sampler(Mw, 6, 32, 21)(lon, lat)
# sea = the big connected areas below sea level (the Qattara and Faiyum depressions stay land); the Dead Sea by its level
neg = Hw < 0
lab, n = label(neg)
size = np.bincount(lab.ravel())
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
big = [i for i in range(1, n+1) if size[i] > 6000 or i in edge]                # open sea, or sea running off the map (the Red Sea)
sea = np.isin(lab, big) | ((Hw < -395) & (lon > 35.2) & (lon < 35.7) & (lat > 31) & (lat < 31.9))
print('wide sea parts', [(int(size[i]), round(float(lat[lab == i].mean()), 1), round(float(lon[lab == i].mean()), 1)) for i in big])
lv = mips(np.maximum(Hw, 0), sea)
enc_w = lambda h, w: np.stack([np.clip(np.round(h/25.6), 0, 255), np.zeros_like(h), np.where(w, 255, 0)], -1).astype(np.uint8)
Image.fromarray(atlas(lv, enc_w)).save(f'{OUT}/wide.png', optimize=True)
print('wide', os.path.getsize(f'{OUT}/wide.png')//1024, 'KB')

# ---- patch: Bethlehem
NAT = (35.20755, 31.70436)                                 # Church of the Nativity
B = en(*NAT)
STEP_P, NP_ = 120.0, 512
e0p, n0p = float(B[0] - STEP_P*NP_/2), float(B[1] - STEP_P*NP_/2)
Mp = mosaic('tiles-bth', 10, range(611, 614), range(415, 418))
lon, lat = grid(e0p, n0p, STEP_P, NP_, NP_)
Hp = sampler(Mp, 10, 611, 415)(lon, lat)
deadsea = Hp < -395
lv = mips(Hp, deadsea)
def enc_p(h, w):
    dm = np.clip(np.round((h + 500)*10), 0, 65535).astype(np.uint16)
    return np.stack([(dm >> 8).astype(np.uint8), (dm & 255).astype(np.uint8), np.where(w, 255, 0).astype(np.uint8)], -1)
Image.fromarray(atlas(lv, enc_p)).save(f'{OUT}/patch.png', optimize=True)
print('patch', os.path.getsize(f'{OUT}/patch.png')//1024, 'KB', 'range', round(float(Hp.min())), round(float(Hp.max())))
hp_at = lambda e, n: float(Hp[int(round((n-n0p)/STEP_P)), int(round((e-e0p)/STEP_P))])

# ---- the buildings round Manger Square (bethlehem.bin), the town's own ground and its lit way: bethlehem.py, run after this

# ---- central Zürich, as city.bin
num = lambda v: float(m.group()) if (m := re.match(r'[\d.]+', str(v).replace(',', '.'))) else 0.0
zd = np.load(f'{D}/dem.npz'); ZH, ZE, ZN = zd['h'], zd['E'], zd['N']; zs = float(ZE[1] - ZE[0])
z_at = lambda e, n: float(ZH[int(round((n - ZN[0])/zs)), int(round((e - ZE[0])/zs))])   # ground, as render.py's hgt
ZC = en(8.5435, 47.3725)                                   # the Limmat between Rathaus and Rudolf-Brun bridges
TOWERS = ('Grossmünster', 'Fraumünster', 'St. Peter')      # drawn from their parts: the towers stand above the naves
HOT = TOWERS + ('ETH Hauptgebäude (HG)', 'Landesmuseum', 'Prime Tower')
SMALL = ('garage', 'garages', 'shed', 'roof', 'carport', 'kiosk', 'hut', 'greenhouse', 'service', 'toilets')
zb, zx = [json.load(open(f'{D}/osm/zurich-{k}.json'))['elements'] for k in ('buildings', 'extra')]
parts = [el for el in zx if el['type'] == 'way']
shapes = []                                                # (ring in scene metres, height, landmark)
for el in [e for e in zb if e['type'] == 'way'] + [e for e in zx if e['type'] == 'relation' and e['tags'].get('type') != 'building']:
    tg = el.get('tags', {}); name = tg.get('name', '')
    rings = [el['geometry']] if el['type'] == 'way' else [m['geometry'] for m in el.get('members', []) if m.get('role') == 'outer' and 'geometry' in m]
    h = num(tg.get('height', '')) or 3.2*num(tg.get('building:levels', '')) or (4.0 if tg.get('building') in SMALL else 13.0)
    hot = name in HOT or el['id'] == 5708936               # the station hall (an unnamed relation)
    if name in TOWERS:                                     # its parts instead; a tower's roof as a narrower prism on top
        lo, la = [q['lon'] for q in rings[0]], [q['lat'] for q in rings[0]]
        for p in parts:
            g = p['geometry']; c = (np.mean([q['lon'] for q in g]), np.mean([q['lat'] for q in g]))
            if not (min(lo) < c[0] < max(lo) and min(la) < c[1] < max(la)): continue
            P, hp, rh = np.array([en(q['lon'], q['lat']) for q in g]), num(p['tags'].get('height', '')), num(p['tags'].get('roof:height', ''))
            shapes.append((P, hp - rh if rh > 4 else hp, True))
            if rh > 4: shapes.append((P.mean(0) + (P - P.mean(0))*.4, hp, True))
        continue
    shapes += [(np.array([en(q['lon'], q['lat']) for q in g]), h, hot) for g in rings]
recs = []
for P, h, hot in shapes:
    if len(P) < 4: continue
    P = approximate_polygon(P, 1.0)
    if len(P) < 4 or (np.hypot(*(P.max(0) - P.min(0))) < 9 and not hot): continue
    if 0.5*np.sum(P[:-1, 0]*P[1:, 1] - P[1:, 0]*P[:-1, 1]) < 0: P = P[::-1]
    P = P[:-1]; c = P.mean(0); rc = float(np.hypot(*(c - ZC)))
    fade = 1 - min(max((rc - 1500)/700, 0), 1)**2           # the city fades out in a circle; the landmarks stay
    if hot: fade = max(fade, .6)
    if fade <= .04 or len(P) > 255: continue
    q = np.round(P - ZC).astype(int)
    recs.append(struct.pack('<BHHBB', len(q), int(min(max(h, 4.0), 130.0)*10), int(z_at(*c)*10), 1 if hot else 0, int(fade*255)) + np.asarray(q, '<i2').tobytes())
open(f'{OUT}/zurich.bin', 'wb').write(struct.pack('<I', len(recs)) + b''.join(recs))
print('zurich buildings', len(recs), os.path.getsize(f'{OUT}/zurich.bin')//1024, 'KB')

# ---- meta: grids, the route's end, pins ([E, N, ground, height above it] as meta.json)
Z = en(8.541, 47.377)
psi = math.atan2(B[0]-Z[0], B[1]-Z[1])
f = (en(29.5, 0)[0] - Z[0]) / (B[0] - Z[0]); MED = Z + (B - Z)*f   # on the route, out over the open sea
med_ll = ll(*MED)
assert float(sampler(Mw, 6, 32, 21)(np.array([med_ll[0]]), np.array([med_ll[1]]))[0]) < -500, 'the sea pin must sit on the sea'
g = hp_at(*B)
MG = B + np.array([-63.0, 3.0])                            # the stable (nativity.py): Manger Square, by the basilica's west front; the star stands over it
zpin = lambda lon, lat, hh: [round(float(en(lon, lat)[0]), 1), round(float(en(lon, lat)[1]), 1), round(z_at(*en(lon, lat)), 1), hh]
meta = {'bethlehem': [float(B[0]), float(B[1])], 'psi': psi, 'zurich': [float(ZC[0]), float(ZC[1])],
        'wide': {'e0': e0w, 'n0': n0w, 'step': STEP_W, 'cols': cols_w, 'rows': rows_w, 'hoff': 0},
        'patch': {'e0': e0p, 'n0': n0p, 'step': STEP_P, 'cols': NP_, 'rows': NP_, 'hoff': 500},
        'pins': {'grossmuenster': zpin(8.54375, 47.37021, 62), 'fraumuenster': zpin(8.54141, 47.36981, 80),
                 'eth': zpin(8.54784, 47.37637, 20), 'primetower': zpin(8.51727, 47.38608, 126),
                 'med': [round(float(MED[0]), 1), round(float(MED[1]), 1), 0, 0],
                 'bethlehem': [round(float(B[0]), 1), round(float(B[1]), 1), round(g, 1), 0],
                 'star': [round(float(MG[0]), 1), round(float(MG[1]), 1), round(g, 1), 2000],
                 'manger': [round(float(MG[0]), 1), round(float(MG[1]), 1), round(hp_at(*MG), 1), 0]}}
json.dump(meta, open(f'{OUT}/xmeta.json', 'w'), separators=(',', ':'))
print(json.dumps(meta), 'heading', round(math.degrees(psi), 2), 'route km', round(float(np.hypot(*(B-Z)))/1000))
