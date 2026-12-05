# Build the drawn-in title data from the team's artist's title artwork.
# Run from the repo root:
#   uv run --with numpy --with scipy --with pillow --with scikit-image python web/scripts/trace-title.py
# Add  --debug D:/Dex/Temp/yrsk-title/debug  to also write a stroke map and a strip of reveal frames.
#
# What it makes
#   web/public/brand/title-lockup.webp       the artwork, 1600 px wide, untouched apart from the resize
#   web/public/brand/title-lockup-time.webp  a "time map": for every pixel of the artwork, the moment the
#                                            pen reaches it (16 bits split over red and green, lossless)
#   web/src/assets/titleLockup.ts            sizes, timings and the stroke table for the component
#
# How it works
#   The artwork is never redrawn. Each stroke below is a list of points a hand would pass through, in the
#   order and direction it would draw. For the girl and the script the points are joined along the
#   centre line (skeleton) of the real pen lines; the marker letters use the points as the marker's path.
#   Every stroke gets a pen-velocity profile: it speeds up out of the start, slows through tight curves
#   and corners (a lateral-acceleration limit) and eases into the end. Between strokes there is a short
#   pen lift (20-48 ms) that grows with the distance travelled in the air. No stroke is shorter than 54 ms. The three parts are then fitted to
#   overlapping windows. Finally a round nib, as wide as the line under it, is pressed along each stroke
#   in time order: each pixel of the artwork takes the time the nib first covers it. A nib only marks
#   pixels of its own part (and, for letters, its own letter), so a stroke never uncovers a neighbour.
#   The page shows the real pixels and only reveals each one when the clock passes its time, so the last
#   frame is the artwork itself.
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra
from skimage.morphology import skeletonize

ROOT = Path.cwd()
SRC = ROOT / "art/brand/title/yorushika-tribute-title-2026-12-05-white-lines.webp"
OUT_ART = ROOT / "web/public/brand/title-lockup.webp"
OUT_TIME = ROOT / "web/public/brand/title-lockup-time.webp"
OUT_TS = ROOT / "web/src/assets/titleLockup.ts"
W = 1600  # web width; height follows the artwork

# Windows (ms) each part is fitted into. They overlap so the title never waits.
WINDOWS = {"girl": (0, 1850), "letters": (1400, 2960), "script": (2640, 3480)}

# Pen model, before fitting (px of the 1600-wide artwork, ms).
PEN = {
    "girl": dict(vmax=2.4, acc=0.022, lat=0.05, v0=0.3, v1=0.22),
    "letters": dict(vmax=2.2, acc=0.016, lat=0.09, v0=0.25, v1=0.2),
    "script": dict(vmax=2.2, acc=0.022, lat=0.045, v0=0.3, v1=0.22),
}
LIFT_BASE, LIFT_PER_PX, LIFT_MAX = 20.0, 0.03, 48.0  # real ms
MIN_STROKE_MS = 54.0  # after fitting: at least three to four frames, so nothing appears at once
TIME_UNIT_MS = 2  # time map resolution; 2 ms keeps the file small and is far below a frame
SOFT_MS = 2.5  # the reveal edge, so the moving front is anti-aliased in time

# Strokes in drawing order. "route": follow the pen-line skeleton through these points.
# "free": the marker's own path (smoothed through the points). (x, y) in 1600-wide artwork pixels.
STROKES = [
    # The girl: hair outline, fringe, face, eyes and lashes, mouth, neck and shoulders.
    ("girl", "hair left", "route", [(797, 22), (640, 80), (560, 200), (525, 330), (535, 394), (545, 378), (575, 424), (590, 413), (598, 480), (610, 456), (650, 502), (700, 505)]),
    ("girl", "hair right", "route", [(799, 22), (945, 75), (1060, 200), (1102, 330), (1088, 424), (1080, 412), (1020, 480), (1010, 475), (985, 490), (957, 516), (962, 478), (930, 468)]),
    ("girl", "fringe middle", "route", [(785, 58), (754, 132), (750, 200), (760, 255), (768, 282), (778, 263), (830, 297)]),
    ("girl", "fringe left lock", "route", [(752, 136), (720, 200), (692, 258)]),
    ("girl", "fringe right", "route", [(817, 56), (850, 120), (863, 170), (860, 240), (858, 300)]),
    ("girl", "fringe right lock", "route", [(864, 174), (890, 225), (910, 262)]),
    ("girl", "face", "route", [(652, 302), (648, 360), (655, 430), (700, 475), (745, 505), (800, 515), (870, 497), (928, 467), (950, 430), (962, 360), (955, 305)]),
    ("girl", "cheek lock", "route", [(656, 434), (670, 470), (686, 500)]),
    ("girl", "left lashes", "route", [(608, 311), (640, 292), (670, 278), (690, 265), (720, 262), (750, 270)]),
    ("girl", "left lash line", "route", [(652, 288), (690, 277), (740, 276)]),
    ("girl", "left eye", "route", [(716, 288), (692, 312), (700, 355), (730, 360), (742, 320), (720, 289)]),
    ("girl", "right lashes", "route", [(840, 273), (880, 266), (908, 267), (930, 276), (955, 295), (978, 311)]),
    ("girl", "right lash line", "route", [(866, 273), (905, 274), (925, 282)]),
    ("girl", "right eye", "route", [(880, 288), (856, 312), (862, 355), (893, 362), (908, 320), (884, 289)]),
    ("girl", "mouth", "route", [(789, 465), (792, 452), (801, 450), (808, 462), (808, 470)]),
    ("girl", "neck left and shoulder", "route", [(765, 508), (764, 530), (757, 551), (735, 553), (700, 578), (665, 612)]),
    ("girl", "neck right and shoulder", "route", [(832, 511), (833, 535), (845, 552), (870, 554), (910, 585), (945, 612)]),
    ("girl", "collar", "route", [(758, 557), (780, 578), (800, 584), (830, 572), (845, 554)]),
    # YORUSHIKA: a broad marker, usual stroke order, letter after letter.
    ("letters", "Y left arm", "free", [(33, 662), (60, 700), (88, 742)]),
    ("letters", "Y right arm and stem", "free", [(157, 664), (120, 712), (92, 752), (89, 800)]),
    ("letters", "O", "ellipse", [(287, 728), (70, 71), (-100, 268)]),  # centre, radii, start/end angle (deg, 0 = right, -90 = top), counter-clockwise on screen
    ("letters", "R stem", "free", [(437, 656), (437, 730), (437, 800)]),
    ("letters", "R bowl", "free", [(440, 655), (492, 655), (530, 670), (540, 700), (525, 730), (490, 743), (462, 743)]),
    ("letters", "R leg", "free", [(490, 748), (520, 776), (548, 806)]),
    ("letters", "U bowl", "free", [(620, 658), (620, 750), (637, 785), (680, 797), (718, 784)]),
    ("letters", "U stem", "free", [(742, 658), (742, 730), (742, 806)]),
    ("letters", "S", "free", [(884, 654), (850, 646), (818, 666), (828, 705), (858, 745), (866, 785), (840, 808), (806, 804)]),
    ("letters", "H left stem", "free", [(950, 656), (950, 730), (950, 800)]),
    ("letters", "H right stem", "free", [(1071, 656), (1068, 730), (1065, 800)]),
    ("letters", "H bar", "free", [(1002, 722), (1030, 722), (1055, 722)]),
    ("letters", "I", "free", [(1163, 656), (1163, 730), (1163, 800)]),
    ("letters", "K stem", "free", [(1255, 656), (1255, 730), (1255, 802)]),
    ("letters", "K arm and leg", "free", [(1360, 658), (1330, 690), (1300, 718), (1325, 748), (1347, 776), (1366, 803)]),
    ("letters", "A left", "free", [(1425, 802), (1460, 725), (1495, 652)]),
    ("letters", "A right", "free", [(1497, 652), (1540, 726), (1578, 800)]),
    ("letters", "A bar", "free", [(1442, 778), (1470, 778), (1498, 778)]),
    # "Tribute": T stem, the word in one flow, then the t cross, the i dot and the long T bar.
    ("script", "T stem", "route", [(1077, 858), (1030, 950), (980, 1046), (972, 1040)]),
    ("script", "r and i", "route", [(1057, 1041), (1069, 1002), (1062, 1027), (1100, 1006), (1146, 997), (1128, 1033), (1140, 1033), (1156, 1005)]),
    ("script", "b", "route", [(1176, 983), (1205, 975), (1240, 920), (1266, 890), (1272, 905), (1225, 958), (1205, 985), (1194, 1028), (1222, 1006), (1250, 990), (1232, 1014), (1205, 1034)]),
    ("script", "u and t", "route", [(1278, 998), (1262, 1030), (1298, 996), (1302, 1040), (1325, 1040), (1352, 1012), (1369, 998), (1372, 978), (1412, 912), (1373, 980), (1374, 1010), (1366, 1040), (1356, 1040), (1356, 1015)]),
    ("script", "e", "route", [(1418, 1016), (1440, 1010), (1462, 993), (1455, 983), (1435, 995), (1433, 1020), (1450, 1031), (1494, 1018)]),
    ("script", "t cross", "route", [(1345, 972), (1380, 976), (1440, 970)]),
    ("script", "i dot", "free", [(1160, 959), (1164, 955), (1169, 950)]),
    ("script", "T bar", "route", [(915, 852), (1000, 868), (1100, 872), (1200, 866), (1280, 862)]),
]


def load():
    im = Image.open(SRC).convert("RGBA")
    h = round(im.size[1] * W / im.size[0])
    small = im.resize((W, h), Image.LANCZOS)
    alpha = np.array(small)[..., 3]
    return small, alpha


def components(alpha):
    core = alpha > 20
    lab, n = nd.label(core, structure=np.ones((3, 3)))
    # Faint edge pixels join the nearest labelled piece.
    _, (iy, ix) = nd.distance_transform_edt(lab == 0, return_indices=True)
    full = lab[iy, ix]
    full[alpha == 0] = 0
    return full, n


def part_of_component(lab, n):
    parts = {}
    for i, sl in enumerate(nd.find_objects(lab), start=1):
        if sl is None:
            continue
        y0, y1 = sl[0].start, sl[0].stop
        parts[i] = "girl" if y1 < 630 else ("letters" if y0 < 700 else "script")
    return parts


class Router:
    """Shortest paths along the pen-line skeleton."""

    def __init__(self, mask):
        sk = skeletonize(mask)
        ys, xs = np.nonzero(sk)
        self.xy = np.stack([xs, ys], 1)
        idx = -np.ones(sk.shape, int)
        idx[ys, xs] = np.arange(len(xs))
        rows, cols, wts = [], [], []
        for dy, dx in [(0, 1), (1, 0), (1, 1), (1, -1)]:
            y2, x2 = ys + dy, xs + dx
            ok = (y2 >= 0) & (y2 < sk.shape[0]) & (x2 >= 0) & (x2 < sk.shape[1])
            ok[ok] = sk[y2[ok], x2[ok]]
            a, b = idx[ys[ok], xs[ok]], idx[y2[ok], x2[ok]]
            w = np.hypot(dx, dy)
            rows += [a, b]; cols += [b, a]; wts += [np.full(len(a), w)] * 2
        n = len(xs)
        self.g = coo_matrix((np.concatenate(wts), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n)).tocsr()

    def snap(self, p):
        d = np.hypot(self.xy[:, 0] - p[0], self.xy[:, 1] - p[1])
        i = int(np.argmin(d))
        if d[i] > 9:
            print(f"  warning: point {p} is {d[i]:.1f}px from any pen line")
        return i

    def route(self, pts):
        ids = [self.snap(p) for p in pts]
        out = [ids[0]]
        for a, b in zip(ids, ids[1:]):
            if a == b:
                continue
            dist, pred = dijkstra(self.g, indices=a, return_predecessors=True, limit=2500)
            if not np.isfinite(dist[b]):
                raise SystemExit(f"no pen-line path between {self.xy[a]} and {self.xy[b]}")
            leg = [b]
            while leg[-1] != a:
                leg.append(pred[leg[-1]])
            out += leg[::-1][1:]
        return self.xy[out].astype(float)


def catmull(pts, step=1.0):
    p = np.array(pts, float)
    p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        p0, p1, p2, p3 = p[i - 1], p[i], p[i + 1], p[i + 2]
        n = max(2, int(np.hypot(*(p2 - p1)) / step) * 3)
        for t in np.linspace(0, 1, n, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(p[-2])
    return np.array(out)


def ellipse(c, r, ang):
    a0, a1 = np.radians(ang[0]), np.radians(ang[1])
    # Screen y points down, so decreasing angle runs counter-clockwise on screen.
    t = np.linspace(a0, a0 - (a1 - a0), int(abs(a1 - a0) * max(r)) + 2)
    return np.stack([c[0] + r[0] * np.cos(t), c[1] + r[1] * np.sin(t)], 1)


def resample(p, step=1.0):
    seg = np.hypot(*np.diff(p, axis=0).T)
    s = np.concatenate([[0], np.cumsum(seg)])
    if s[-1] < 1e-6:
        return p[:1].repeat(2, 0), np.array([0.0, 0.0])
    q = np.arange(0, s[-1], step)
    q = np.append(q, s[-1])
    return np.stack([np.interp(q, s, p[:, 0]), np.interp(q, s, p[:, 1])], 1), q


def smooth_path(p, sigma):
    if len(p) < 5 or sigma <= 0:
        return p
    pad = int(3 * sigma) + 1
    a = np.vstack([p[:1].repeat(pad, 0), p, p[-1:].repeat(pad, 0)])
    a = nd.gaussian_filter1d(a, sigma, axis=0)[pad:-pad]
    a[0], a[-1] = p[0], p[-1]
    return a


def curvature(p):
    if len(p) < 5:
        return np.zeros(len(p))
    d = np.gradient(smooth_path(p, 3.0), axis=0)
    ang = np.unwrap(np.arctan2(d[:, 1], d[:, 0]))
    k = np.abs(np.gradient(ang))
    return nd.gaussian_filter1d(k, 3.0)


def velocity_times(p, s, pen):
    """Time (ms) at each sample: accelerate out of the start, slow in curves, ease into the end."""
    k = curvature(p)
    v = np.minimum(pen["vmax"], np.sqrt(pen["lat"] / np.maximum(k, 1e-4)))
    v[0] = min(v[0], pen["v0"])
    v[-1] = min(v[-1], pen["v1"])
    ds = np.diff(s)
    for i in range(1, len(v)):
        v[i] = min(v[i], np.sqrt(v[i - 1] ** 2 + 2 * pen["acc"] * ds[i - 1]))
    for i in range(len(v) - 2, -1, -1):
        v[i] = min(v[i], np.sqrt(v[i + 1] ** 2 + 2 * pen["acc"] * ds[i]))
    vm = 0.5 * (v[1:] + v[:-1])
    t = np.concatenate([[0], np.cumsum(ds / np.maximum(vm, 1e-3))])
    if t[-1] <= 0:
        t = np.linspace(0, 1.0, len(t))
    return t, v


def rdp(p, eps):
    if len(p) < 3:
        return p
    a, b = p[0], p[-1]
    ab = b - a
    n = np.hypot(*ab)
    d = np.abs(ab[0] * (p[:, 1] - a[1]) - ab[1] * (p[:, 0] - a[0])) / n if n > 1e-9 else np.hypot(*(p - a).T)
    i = int(np.argmax(d))
    if d[i] > eps:
        return np.vstack([rdp(p[: i + 1], eps)[:-1], rdp(p[i:], eps)])
    return np.vstack([a, b])


def main():
    debug = sys.argv[sys.argv.index("--debug") + 1] if "--debug" in sys.argv else None
    small, alpha = load()
    H = alpha.shape[0]
    lab, n = components(alpha)
    comp_part = part_of_component(lab, n)
    part_map = np.zeros(alpha.shape, "U8")
    for i, pt in comp_part.items():
        part_map[lab == i] = pt
    solid = alpha > 110
    dt = nd.distance_transform_edt(solid)
    router = Router(solid & np.isin(part_map, ["girl", "script"]))

    # 1. Paths and pen profiles.
    strokes = []
    for part, name, kind, pts in STROKES:
        if kind == "route":
            raw = router.route(pts)
            path = smooth_path(raw, 2.5)
        elif kind == "ellipse":
            path = ellipse(*pts)
        else:
            path = catmull(pts)
        path, s = resample(path, 1.0)
        t, v = velocity_times(path, s, PEN[part])
        strokes.append(dict(part=part, name=name, path=path, s=s, t=t, v=v))

    # 2. Schedule: strokes in order with pen lifts, each part fitted to its window. Pen lifts are real
    #    milliseconds (not scaled), and no stroke is shorter than MIN_STROKE_MS after fitting.
    for part, (w0, w1) in WINDOWS.items():
        group = [k for k in strokes if k["part"] == part]
        gaps = [0.0] + [
            min(LIFT_MAX, LIFT_BASE + LIFT_PER_PX * np.hypot(*(b["path"][0] - a["path"][-1])))
            for a, b in zip(group, group[1:])
        ]
        natural = np.array([k["t"][-1] for k in group])
        room = w1 - w0 - sum(gaps)
        if len(group) * MIN_STROKE_MS > room:
            raise SystemExit(f"{part}: window too short for {len(group)} strokes")
        lo, hi = 0.0, 10.0  # find the scale where the fitted strokes (none under the minimum) fill the room
        for _ in range(60):
            scale = 0.5 * (lo + hi)
            lo, hi = (scale, hi) if np.maximum(natural * scale, MIN_STROKE_MS).sum() < room else (lo, scale)
        dur = np.maximum(natural * scale, MIN_STROKE_MS) / scale
        clock = float(w0)
        for k, gap, d in zip(group, gaps, dur):
            clock += gap
            k["abs"] = clock + k["t"] * (d * scale / k["t"][-1])
            k["start"], k["end"] = k["abs"][0], k["abs"][-1]
            clock = k["end"]
        print(f"{part}: {len(group)} strokes, fitted x{scale:.2f} into {w0}-{w1} ms, lifts {min(gaps[1:]):.0f}-{max(gaps):.0f} ms")
    total = max(k["end"] for k in strokes)

    # 3. Press the nib along every stroke in time order.
    INF = np.float32(1e9)
    tmap = np.full(alpha.shape, INF, np.float32)
    yy, xx = np.mgrid[-60:61, -60:61]
    rr = np.hypot(xx, yy)
    for k in sorted(strokes, key=lambda k: k["start"]):
        p = k["path"]
        xi = np.clip(np.round(p[:, 0]).astype(int), 0, W - 1)
        yi = np.clip(np.round(p[:, 1]).astype(int), 0, H - 1)
        r_line = dt[yi, xi]
        med = float(np.median(r_line[r_line > 0])) if (r_line > 0).any() else 2.0
        radius = np.clip(r_line, 0.7 * med, 1.15 * med) + 0.8
        if k["part"] == "letters":
            radius = np.clip(r_line, 0.8 * med, 1.35 * med) + 4.0
        own = part_map == k["part"]
        if k["part"] == "letters":
            ids, counts = np.unique(lab[yi, xi][lab[yi, xi] > 0], return_counts=True)
            # A letter stroke marks only its own letter (the H is cut in two pieces).
            own = np.isin(lab, ids[counts > 3])
        step = 2 if k["part"] == "letters" else 1
        for j in range(0, len(p), step):
            r = radius[j]
            ri = int(np.ceil(r))
            cx, cy = xi[j], yi[j]
            y0, y1, x0, x1 = max(0, cy - ri), min(H, cy + ri + 1), max(0, cx - ri), min(W, cx + ri + 1)
            disk = rr[y0 - cy + 60 : y1 - cy + 60, x0 - cx + 60 : x1 - cx + 60] <= r
            win = tmap[y0:y1, x0:x1]
            m = disk & own[y0:y1, x0:x1] & (win > k["abs"][j])
            win[m] = k["abs"][j]
        k["n_raw"] = len(p)
        k["n_simple"] = len(rdp(p, 0.75))

    # 4. Ink the nib missed (edges, square ends) takes the time of the nearest marked pixel of its piece.
    ink = alpha > 0
    missed_core = solid & (tmap >= INF)
    report = []
    ml, mn = nd.label(missed_core, structure=np.ones((3, 3)))
    for i, sl in enumerate(nd.find_objects(ml), start=1):
        size = int((ml[sl] == i).sum())
        if size >= 25:
            report.append((size, sl[1].start, sl[0].start, sl[1].stop, sl[0].stop))
    for i in range(1, n + 1):
        sl = nd.find_objects((lab == i).astype(int))[0]
        sub_lab = lab[sl] == i
        sub = tmap[sl]
        marked = sub_lab & (sub < INF)
        if not marked.any():
            print(f"  warning: piece {i} at {sl} is never drawn")
            continue
        _, (iy, ix) = nd.distance_transform_edt(~marked, return_indices=True)
        fill = sub_lab & (sub >= INF)
        sub[fill] = sub[iy, ix][fill]
    # Background just outside the ink takes the nearest ink time, so a resampled pixel never shows early.
    has = ink & (tmap < INF)
    dist, (iy, ix) = nd.distance_transform_edt(~has, return_indices=True)
    tmap = np.where(has, tmap, np.where(dist <= 6, tmap[iy, ix], 0))
    tmap[tmap >= INF] = 0

    # 5. Write the files.
    OUT_ART.parent.mkdir(parents=True, exist_ok=True)
    art = np.zeros(alpha.shape + (4,), np.uint8)
    art[..., :3] = 255
    art[..., 3] = alpha
    Image.fromarray(art, "RGBA").save(OUT_ART, "WEBP", lossless=True, quality=100, method=6, exact=False)
    q = np.clip(np.round(tmap / TIME_UNIT_MS), 0, 65535).astype(np.uint32)
    enc = np.zeros(alpha.shape + (3,), np.uint8)
    enc[..., 0] = q >> 8
    enc[..., 1] = q & 255
    Image.fromarray(enc, "RGB").save(OUT_TIME, "WEBP", lossless=True, quality=100, method=6)
    # Round-trip check: the decoded time map must be bit-exact.
    back = np.array(Image.open(OUT_TIME).convert("RGB")).astype(np.uint32)
    assert np.array_equal((back[..., 0] << 8) | back[..., 1], q), "time map did not survive encoding"

    span = total + SOFT_MS
    full_scale = 65535 * TIME_UNIT_MS
    parts = {p: [round(min(k["start"] for k in strokes if k["part"] == p)), round(max(k["end"] for k in strokes if k["part"] == p))] for p in WINDOWS}
    table = [[k["part"][0], round(k["start"]), round(k["end"])] for k in strokes]
    ts = f"""// Generated by web/scripts/trace-title.py from the team's artist's title artwork. Do not edit by hand.
// The time map holds, for each pixel, when the pen reaches it: (red * 256 + green) * {TIME_UNIT_MS} ms.

export const TITLE_LOCKUP = {{
  width: {W},
  height: {H},
  /** ms from the first pen touch until every pixel is shown. */
  duration: {int(np.ceil(span))},
  /** The time map's full scale in ms (65535 = this many ms). */
  timeSpan: {full_scale},
  /** Soft edge of the moving reveal, ms. */
  soft: {SOFT_MS},
  art: '/brand/title-lockup.webp',
  timeMap: '/brand/title-lockup-time.webp',
  /** [first stroke start, last stroke end] in ms. */
  parts: {json.dumps(parts)} as Record<'girl' | 'letters' | 'script', [number, number]>,
  /** Every stroke in drawing order: [part (g girl, l letters, s script), start ms, end ms]. */
  strokes: {json.dumps(table)} as [string, number, number][],
}} as const;
"""
    OUT_TS.write_text(ts, encoding="utf-8", newline="\n")

    # Report.
    print(f"strokes: {len(strokes)}, path points: {sum(k['n_raw'] for k in strokes)} sampled, {sum(k['n_simple'] for k in strokes)} after simplifying")
    print(f"duration: {span:.0f} ms; parts {parts}")
    for k in strokes:
        print(f"  {k['part']:7s} {k['name']:26s} {k['start']:6.0f}-{k['end']:6.0f} ms  {k['s'][-1]:6.0f} px  vmin {k['v'].min():.2f} vmax {k['v'].max():.2f}")
    print(f"missed solid ink clusters (>=25 px): {len(report)}")
    for r in sorted(report, reverse=True)[:30]:
        print("  ", r)
    print(f"art {OUT_ART.stat().st_size} B, time map {OUT_TIME.stat().st_size} B")

    if debug:
        dbg = Path(debug)
        dbg.mkdir(parents=True, exist_ok=True)
        base = np.zeros(alpha.shape + (3,), np.uint8)
        base[...] = (25, 27, 32)
        af = alpha[..., None].astype(float) / 255
        img = Image.fromarray((base * (1 - af) + 85 * af).astype(np.uint8))
        d = ImageDraw.Draw(img)
        for i, k in enumerate(strokes):
            hue = (i * 0.17) % 1
            col = tuple(int(255 * c) for c in __import__("colorsys").hsv_to_rgb(hue, 0.85, 1))
            pts = [tuple(x) for x in k["path"]]
            d.line(pts, fill=col, width=2)
            d.ellipse([pts[0][0] - 4, pts[0][1] - 4, pts[0][0] + 4, pts[0][1] + 4], outline=col)
            d.text((pts[0][0] + 5, pts[0][1] - 12), str(i + 1), fill=col)
        img.save(dbg / "strokes.png")
        # Reveal frames straight from the time map.
        frames = []
        for t in np.arange(150, span + 200, 200):
            a = alpha * (np.clip((t - np.round(tmap / TIME_UNIT_MS) * TIME_UNIT_MS) / SOFT_MS + 1, 0, 1))
            f = (25 + (246 - 25) * a[..., None] / 255).astype(np.uint8).repeat(3, 2)
            fi = Image.fromarray(f).resize((W // 4, H // 4), Image.LANCZOS)
            ImageDraw.Draw(fi).text((4, 4), f"{t:.0f} ms", fill=(255, 200, 0))
            frames.append(fi)
        cols = 4
        rows = (len(frames) + cols - 1) // cols
        sheet = Image.new("RGB", (cols * (W // 4), rows * (H // 4)))
        for i, f in enumerate(frames):
            sheet.paste(f, ((i % cols) * (W // 4), (i // cols) * (H // 4)))
        sheet.save(dbg / "frames.png")
        tv = (tmap / span * 255).clip(0, 255).astype(np.uint8)
        Image.fromarray(tv).save(dbg / "timemap.png")


if __name__ == "__main__":
    main()
