# The Nativity for the Christmas film (assets/hero3d/xmas/nativity.bin): a gabled wooden stable with the manger and the
# Child, Mary kneeling, Joseph with his staff and two shepherds with their sheep (the kings are still on the road: they
# ride their camels in kings.bin, and the shepherds coming down from the hills walk as flock.bin), as low-poly volumes for film3d.js's
# hidden-line style: the faces fill the depth buffer, the edges are drawn as lines. Life-size metres, x to the right as
# seen from the front, y into the stable, z up, origin at the middle of its open front on the ground; film3d.js turns it
# to face the camera's approach, scales it and stands it on xmeta's 'manger' pin.
# Each edge keeps its two faces' normals: a crease (or an open border, or a line drawn on purpose) always shows, a smooth
# edge only where it turns from the camera (a silhouette), so the rounded figures read by their outlines.
#   nativity.bin  u32 nV, nT, nE | i16 vertices (mm) x3 | u16 triangles x3 | u16 edges x2 | i8 their normals x6 | u8 [k0, k1, crease]
#   flock.bin     the same: a shepherd walking with his crook and lantern (in his left hand at (-.32, .28, .95)), three sheep
#                 ahead of him; forward is +y, his feet at the origin
#   kings.bin     the same: the three kings on their camels, one behind the other, forward +y, the first camel's feet at the
#                 origin
import numpy as np, os, math
D = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(D, '..', '..', 'assets', 'hero3d', 'xmas', 'nativity.bin')
from lowpoly import *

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

# ---- two shepherds, come in from the right: one kneels, his hands joined; one stands leaning on his crook. Their sheep
def headcloth(z):                                         # a cloth over the head (z: the head's middle), falling wide to the
    loft([vr(.0, z - .24, .24, .2), vr(.0, z - .13, .18, .16), vr(.01, z - .02, .13, .13), vr(.01, z + .05, .125, .125),
          vr(.01, z + .12, .1, .1), vr(.01, z + .16, .05, .055)], 14, bands=(3,))   # shoulders, a cord round it
def crook(x, y, z0, z1):                                  # a staff, its hook turned out
    tube((x, y, z0), (x, y, z1), .028, .024, 6, steps=2)
    line([(x, y, z1), (x + .02, y, z1 + .1), (x + .08, y, z1 + .17), (x + .16, y, z1 + .15), (x + .19, y, z1 + .07), (x + .15, y, z1 + .01)], [1]*6)
def shepherd(pose):
    if pose == 'kneel':
        loft([vr(.05, 0, .28, .38), vr(.02, .12, .26, .35), vr(-.02, .3, .23, .27), vr(-.01, .46, .2, .17), vr(.02, .64, .21, .15),
              vr(.05, .78, .22, .14), vr(.07, .84, .11, .1), vr(.08, .87, .07, .07)], 14, bands=(3,))
        headcloth(.98); beam((0, .2, .62), (0, .3, .78), (1, 0, 0), .07, .06)
    else:                                                 # standing or walking: a robe girt at the waist, a cloak's fall behind
        loft([vr(0, 0, .26, .22), vr(-.02, .45, .23, .19), vr(0, .95, .21, .16), vr(0, 1.25, .22, .15), vr(0, 1.38, .22, .15),
              vr(.01, 1.44, .12, .11), vr(.02, 1.47, .07, .07)], 14, bands=(2,))
        headcloth(1.6)
        tube((.2, 0, 1.36), (.3, .2, 1.1), .05, .045); crook(.32, .22, 0, 1.62)
def sheep(x, y, face, lying=False):                      # a rounded fleece, the head held up and forward, ears out
    figure(x, y, face); zb = .3 if lying else .56
    loft([((0, yy, zb + dz), (r, 0, 0), (0, 0, r*.95)) for yy, r, dz in ((-.52, .08, .02), (-.46, .2, .02), (-.3, .29, .04), (-.05, .32, .05), (.18, .3, .05), (.34, .22, .04), (.42, .1, .05))], 12)
    tube((0, .36, zb + .12), (0, .72, zb + .3), .14, .075, 8)
    for sx in (-1, 1): line([(sx*.07, .5, zb + .34), (sx*.2, .46, zb + .3)], [.9, .9])
    if not lying:
        for lx, ly in ((-.14, .25), (.14, .25), (-.14, -.3), (.14, -.3)): tube((lx, ly, zb - .18), (lx, ly + .02, 0), .045, .035, 6, steps=2)
figure(1.75, .45, -75); shepherd('kneel')
figure(2.95, -.25, -70); shepherd('stand')
sheep(3.6, -.85, -125); sheep(-1.95, 1.05, 75, lying=True)

# ---- the ground: the square as a hidden face (so the streets below it never show through), and scan lines across the
# view, fading out round the stable
XF[:] = [0, 0, 0]
ring = [(1 + 22*math.cos(a), 1 + 22*math.sin(a), -.03) for a in np.linspace(0, 2*math.pi, 33)[:-1]]
mesh(ring + [(1, 1, -.03)], [(i, (i + 1) % 32, 32) for i in range(32)], [(1, 1, -1)]*32, edges=False)
for y in np.arange(-2.6, 4.7, .4):
    xs = np.linspace(-5.5, 6.5, 13)
    k = [.3*max(0, 1 - ((x - .5)/6)**2 - ((y - 1)/4)**2)**2 for x in xs]
    line([(x, y, .005) for x in xs], k)

write(OUT)

# ---- a shepherd coming down from the hills: walking with his crook, a lantern in his left hand, three sheep ahead of him
figure(0, 0, 0); shepherd('walk')
tube((-.2, 0, 1.36), (-.3, .2, 1.02), .05, .045); box(-.37, -.27, .23, .33, .82, .98, 1.0)    # his arm, the lantern
line([(-.32, .28, .98), (-.32, .28, 1.04)], [1, 1])
sheep(-.75, 1.5, 12); sheep(.65, 2.2, -8); sheep(-.05, 3.15, 4)
write(OUT.replace('nativity.bin', 'flock.bin'))

# ---- the three kings on their camels, one behind the other, with their gifts
def camel(x, y, gift):
    figure(x, y, 0)
    for lx, ly in ((-.2, .55), (.2, .55), (-.2, -.62), (.2, -.62)):
        tube((lx, ly, 1.38), (lx*.9, ly + .04, .62), .085, .065, 6, steps=2); tube((lx*.9, ly + .04, .62), (lx*.9, ly + .06, 0), .06, .05, 6, steps=2)
    loft([((0, yy, z), (r, 0, 0), (0, 0, r*1.05)) for yy, r, z in ((-.98, .14, 1.48), (-.82, .3, 1.52), (-.5, .38, 1.55), (0, .41, 1.56), (.45, .38, 1.56), (.76, .3, 1.58), (.92, .17, 1.62))], 12)
    loft([vr(-.08, 1.86, .32, .48), vr(-.08, 2.04, .24, .34), vr(-.06, 2.18, .12, .16)], 12)      # the hump
    tube((0, .82, 1.62), (0, 1.2, 1.74), .17, .12, 8); tube((0, 1.2, 1.74), (0, 1.36, 2.12), .12, .1, 8)   # the neck
    tube((0, 1.3, 2.14), (0, 1.76, 2.06), .13, .07, 8)                                                     # the head
    line([(0, -.98, 1.48), (0, -1.06, 1.1), (0, -1.04, .98)], [.8, .8, .8])
    box(-.36, .36, .12, .62, 1.9, 1.98, .8)                                                                # the saddle's cloth
    loft([vr(.38, 1.98, .3, .26), vr(.38, 2.3, .24, .19), vr(.38, 2.58, .22, .16), vr(.38, 2.72, .23, .16), vr(.39, 2.78, .12, .11), vr(.4, 2.81, .07, .07)], 14, bands=(2,))
    ball((0, .42, 2.92), .11); crown(2.99, .1, .14)
    for sx in (-1, 1): tube((sx*.2, .42, 2.0), (sx*.34, .58, 1.55), .07, .055, 6, steps=2)              # the legs, down the flanks
    tube((-.2, .38, 2.66), (-.06, .66, 2.42), .05, .045, 6, steps=2); tube((.2, .38, 2.66), (.06, .66, 2.42), .05, .045, 6, steps=2)
    if gift == 0: box(-.1, .1, .62, .78, 2.36, 2.5)
    elif gift == 1: lathe((0, .7, 2.32), [(.045, 0), (.08, .06), (.07, .13), (.045, .16), (.06, .19), (.02, .24)])
    else: lathe((0, .7, 2.3), [(.05, 0), (.065, .14), (.045, .24), (.055, .27), (.035, .3), (.01, .34)])
camel(0, 0, 0); camel(.7, -4.4, 1); camel(-.5, -8.8, 2)
write(OUT.replace('nativity.bin', 'kings.bin'))
