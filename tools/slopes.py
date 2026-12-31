"""Builds src/slopes.js: the slope of each mapped green, from the free USGS 3DEP aerial LiDAR.

    pip install numpy laspy lazrs
    node tools/greens.mjs > greens.json
    python3 tools/slopes.py greens.json <survey name> > src/slopes.js

Survey names and where they cover: https://usgs.entwine.io
Slopes are the best-fitting plane within 2.5 m of each point, so ripples smaller than that are lost.
"""
import concurrent.futures as cf, io, json, math, sys, urllib.request
import laspy, numpy as np

greens, survey = json.load(open(sys.argv[1])), sys.argv[2]
BASE = f'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{survey}/'
R, M = 6378137.0, 6371008.8 * math.pi / 180


def get(path):
    for attempt in range(4):
        try:
            return urllib.request.urlopen(BASE + path, timeout=40).read()
        except OSError:
            if attempt == 3:
                raise


def merc(lat, lng):
    return R * math.radians(lng), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def inside(x, y, ring):
    c = np.zeros(len(x), bool)
    for a, b in zip(ring, np.roll(ring, 1, 0)):
        c ^= ((a[1] > y) != (b[1] > y)) & (x < (b[0] - a[0]) * (y - a[1]) / ((b[1] - a[1]) or 1e-9) + a[0])
    return c


def plane(x, y, z):
    """Gradient east and north, ignoring stray returns such as flags and people."""
    A, keep = np.c_[x, y, np.ones(len(x))], np.ones(len(x), bool)
    for _ in range(4):
        c = np.linalg.lstsq(A[keep], z[keep], rcond=None)[0]
        r = np.abs(z - A @ c)
        keep = r < 3 * max(.01, 1.48 * np.median(r[keep]))
    return c[0], c[1]


rings = [np.array([merc(*p) for p in g]) for g in greens]
boxes = [(*(r.min(0) - 6), *(r.max(0) + 6)) for r in rings]
ept = json.loads(get('ept.json'))
low, size = ept['bounds'][:3], ept['bounds'][3] - ept['bounds'][0]


def wanted(key):
    d, x, y, _ = map(int, key.split('-'))
    s = size / 2 ** d
    x0, y0 = low[0] + x * s, low[1] + y * s
    return any(x0 < b[2] and x0 + s > b[0] and y0 < b[3] and y0 + s > b[1] for b in boxes)


def points(key):
    l = laspy.read(io.BytesIO(get(f'ept-data/{key}.laz')))
    p = np.c_[np.array(l.x), np.array(l.y), np.array(l.z)][np.array(l.classification) == 2]  # ground only
    keep = np.zeros(len(p), bool)
    for b in boxes:
        keep |= (p[:, 0] > b[0]) & (p[:, 0] < b[2]) & (p[:, 1] > b[1]) & (p[:, 1] < b[3])
    return p[keep]


nodes, todo = set(), ['0-0-0-0']
with cf.ThreadPoolExecutor(12) as pool:
    while todo:
        found = list(pool.map(lambda k: json.loads(get(f'ept-hierarchy/{k}.json')), todo))
        todo = []
        for page in found:
            for key, n in page.items():
                if wanted(key):
                    todo.append(key) if n == -1 else nodes.add(key) if n > 0 else None
    P = np.vstack(list(pool.map(points, sorted(nodes))))

lat = np.degrees(2 * np.arctan(np.exp(P[:, 1] / R)) - math.pi / 2)
lng = np.degrees(P[:, 0] / R)
print('// Made by tools/slopes.py from the USGS 3D Elevation Program (public domain).')
print(f'// Survey: {survey}. e and n are the rise to the east and north in tenths of a percent, on a')
print('// 1 m grid whose first cell is centred x0, y0 metres east and north of `at`; null is off the green.')
print('export const SLOPES = [')
for g in greens:
    o = np.mean(g, 0)
    k = M * math.cos(math.radians(o[0]))
    ring = np.c_[(np.array(g)[:, 1] - o[1]) * k, (np.array(g)[:, 0] - o[0]) * M]
    x, y = (lng - o[1]) * k, (lat - o[0]) * M
    on = inside(x, y, ring)  # leaving out the banks around the green
    x, y, z = x[on], y[on], P[on, 2]
    x0, y0 = np.floor(ring.min(0))
    cols, rows = (np.ceil(ring.max(0)) - (x0, y0) + 1).astype(int)
    E, N = [], []
    for j in range(rows):
        for i in range(cols):
            a, b, s = x0 + i, y0 + j, None
            if inside(np.array([a]), np.array([b]), ring)[0]:
                for reach in (2.5, 3.5):
                    m = np.hypot(x - a, y - b) < reach
                    if m.sum() >= 18:
                        s = plane(x[m], y[m], z[m])
                        break
            E.append(None if s is None else round(s[0] * 1000))
            N.append(None if s is None else round(s[1] * 1000))
    print('  ' + json.dumps({'at': {'lat': round(o[0], 7), 'lng': round(o[1], 7)}, 'x0': int(x0), 'y0': int(y0), 'cols': int(cols), 'e': E, 'n': N}, separators=(',', ':')).replace('null', '') + ',')
print('];')
