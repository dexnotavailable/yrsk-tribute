"""Trace a line-drawing mascot JPG into a layered sticker SVG (ids: sticker, body, lines/line-a..c).

Run (from anywhere):
  uv run --with potracer --with scipy --with numpy --with pillow python web/scripts/trace-mascot.py INPUT.jpg OUTPUT.svg

Contains no artwork. line-a is the ink only (no colour fringe); line-b/line-c are the same ink
warped by a smooth random field, for a "boiling line" animation. All scale values below are in
pixels of the 1200px source.
"""
import argparse
import numpy as np
import potrace
from PIL import Image
from scipy import ndimage as ndi

S = 3  # upscale factor for tracing


def disk(r):
    y, x = np.ogrid[-r:r + 1, -r:r + 1]
    return x * x + y * y <= r * r


def smooth_mask(m, sigma):
    return ndi.gaussian_filter(m.astype(np.float32), sigma) > 0.5


def num(v):
    t = f"{v:.1f}"
    if t.endswith(".0"):
        t = t[:-2]
    if t.startswith("0."):
        t = t[1:]
    elif t.startswith("-0."):
        t = "-" + t[2:]
    return "0" if t in ("-0", "") else t


def trace(mask, alpha=1.3, opt=2.4, turd=6):
    """Trace a boolean mask (True = filled) to a compact SVG path (relative commands, 1 decimal,
    coordinates divided by S and shifted by the global offset OFF)."""
    bm = potrace.Bitmap(~mask)  # potracer inverts its input
    plist = bm.trace(turdsize=turd, turnpolicy=potrace.POTRACE_TURNPOLICY_MINORITY,
                     alphamax=alpha, opticurve=True, opttolerance=opt)
    out = []

    def q(p):  # rounded absolute point in output units
        return (round((p.x - OFF[0]) / S, 1), round((p.y - OFF[1]) / S, 1))

    def join(vals):
        s = ""
        for v in vals:
            t = num(v)
            s += t if (not s or t.startswith("-")) else (" " + t)
        return s

    for curve in plist:
        cur = q(curve.start_point)
        parts = ["M" + join(cur)]
        for seg in curve.segments:
            if seg.is_corner:
                pts = [q(seg.c), q(seg.end_point)]
                for pt in pts:
                    parts.append("l" + join((pt[0] - cur[0], pt[1] - cur[1])))
                    cur = pt
            else:
                p1, p2, p3 = q(seg.c1), q(seg.c2), q(seg.end_point)
                parts.append("c" + join((p1[0] - cur[0], p1[1] - cur[1], p2[0] - cur[0],
                                         p2[1] - cur[1], p3[0] - cur[0], p3[1] - cur[1])))
                cur = p3
        parts.append("z")
        out.append("".join(parts))
    return "".join(out)


def warp(gray, seed, amp=1.2, wavelength=80):
    """Warp a (upscaled) image by a smooth random displacement field. amp, wavelength in 1x px."""
    rng = np.random.default_rng(seed)
    sig = wavelength * S / 4.5
    h, w = gray.shape
    coarse = 4  # build the field at lower res for speed
    fields = []
    for _ in range(2):
        n = rng.standard_normal((h // coarse, w // coarse)).astype(np.float32)
        n = ndi.gaussian_filter(n, sig / coarse, mode="wrap")
        n *= (amp * S * 0.55) / n.std()  # std ~0.55*amp so peaks reach ~amp..1.5amp
        fields.append(ndi.zoom(n, coarse, order=1)[:h, :w])
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return ndi.map_coordinates(gray, [yy + fields[0], xx + fields[1]], order=1, mode="nearest")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src")
    ap.add_argument("dst")
    ap.add_argument("--blur", type=float, default=1.2, help="blur (source px) before the contour")
    ap.add_argument("--floor", type=float, default=45, help="ink strength treated as full for faint lines")
    ap.add_argument("--minfrac", type=float, default=0.45, help="ignore ink weaker than floor*minfrac")
    ap.add_argument("--half", type=float, default=0.5, help="contour level as a fraction of local max")
    ap.add_argument("--close", type=float, default=14, help="gap-closing radius for the silhouette")
    ap.add_argument("--debug", help="folder for intermediate masks")
    a = ap.parse_args()

    img = Image.open(a.src).convert("RGB")
    W, H = img.size
    big = img.resize((W * S, H * S), Image.LANCZOS)
    rgb = np.asarray(big).astype(np.float32)
    mx = rgb.max(2)  # dark only where R, G and B are all dark
    d = ndi.gaussian_filter(255.0 - mx, a.blur * S)  # ink strength, 0 = paper
    # half-maximum contour relative to the strongest ink nearby: every line (bold or faint)
    # gets the same natural width and faint lines stay unbroken
    mloc = ndi.maximum_filter(d, size=int(5 * S) | 1)
    mloc = ndi.gaussian_filter(mloc, 1.5 * S)
    dark = np.clip(d / np.maximum(mloc, a.floor) * 0.5 / a.half, 0, 1).astype(np.float32)  # 0.5 = edge
    dark[d < a.floor * a.minfrac] = 0
    dark = ndi.gaussian_filter(dark, 0.9 * S)

    ink = dark > 0.5
    ink = ndi.binary_opening(ink, structure=np.ones((2, 2)))
    lab, n = ndi.label(ink, structure=np.ones((3, 3)))
    sizes = ndi.sum(ink, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool)
    keep[1:] = sizes >= 14  # drop specks (px at upscaled size)
    ink = keep[lab]

    # silhouette: close gaps in the outer line (distance-transform closing, radius CLOSE px),
    # flood the outside from the corners, keep everything else
    CLOSE = a.close
    pad = (CLOSE + 4) * S
    ip = np.pad(ink, pad)
    dil = ndi.distance_transform_edt(~ip) <= CLOSE * S
    outside_c = ~dil
    lab, n = ndi.label(outside_c)
    outside_c = lab == lab[0, 0]  # the background component touching the corner
    # grow the outside back by CLOSE so the body hugs the outer ink line again
    inner = ndi.distance_transform_edt(~outside_c)  # distance from the outside region
    body = inner > CLOSE * S - 1.5 * S
    body = body | ip  # never clip ink
    body = body[pad:-pad, pad:-pad]
    body = ndi.binary_fill_holes(body)
    body = smooth_mask(ndi.binary_opening(body, structure=disk(2 * S)), 1.5 * S)
    lab, n = ndi.label(body)  # keep the biggest piece only
    if n > 1:
        body = lab == (1 + int(np.argmax(ndi.sum(body, lab, range(1, n + 1)))))
    body = ndi.binary_fill_holes(body)

    # sticker: grow 16px, round it, close pockets
    dist = ndi.distance_transform_edt(~body)
    stick = dist <= 16 * S
    stick = ndi.binary_closing(np.pad(stick, 40 * S), structure=disk(14 * S))[40 * S:-40 * S, 40 * S:-40 * S]
    stick = smooth_mask(stick, 3 * S)
    stick = ndi.binary_fill_holes(stick)

    ys, xs = np.nonzero(stick)
    margin = 0.03 * max(xs.max() - xs.min(), ys.max() - ys.min())
    global OFF
    OFF = (xs.min() - margin, ys.min() - margin)
    vw = (xs.max() - xs.min() + 2 * margin) / S
    vh = (ys.max() - ys.min() + 2 * margin) / S

    def ink_mask(arr):
        m = arr > 0.5
        m = ndi.binary_opening(m, structure=np.ones((2, 2)))
        return m

    line_a = trace(ink_mask(dark), turd=10)
    seeds = (11, 23)
    line_bc = []
    for sd in seeds:
        w = warp(dark, sd)
        line_bc.append(trace(ink_mask(w), turd=10))
    sticker_d = trace(stick, alpha=1.2, opt=1.5, turd=500)
    body_d = trace(body, alpha=1.2, opt=1.5, turd=500)

    if a.debug:
        import os
        os.makedirs(a.debug, exist_ok=True)
        for k, v in (("ink", ink), ("body", body), ("sticker", stick)):
            Image.fromarray((v * 255).astype(np.uint8)).save(f"{a.debug}/{k}.png")

    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {vw:.1f} {vh:.1f}" fill="none">'
           f'<title>Placeholder mascot</title>'
           f'<path id="sticker" fill="#FFFFFF" d="{sticker_d}"/>'
           f'<path id="body" fill="#FFFFFF" d="{body_d}"/>'
           f'<g id="lines">'
           f'<path id="line-a" fill="#14224A" fill-rule="evenodd" d="{line_a}"/>'
           f'<path id="line-b" fill="#14224A" fill-rule="evenodd" display="none" d="{line_bc[0]}"/>'
           f'<path id="line-c" fill="#14224A" fill-rule="evenodd" display="none" d="{line_bc[1]}"/>'
           f'</g></svg>')
    import os
    os.makedirs(os.path.dirname(os.path.abspath(a.dst)), exist_ok=True)
    with open(a.dst, "w", encoding="utf-8") as fh:
        fh.write(svg)
    print(f"wrote {a.dst}: {len(svg)/1024:.1f} KB viewBox 0 0 {vw:.1f} {vh:.1f}")


if __name__ == "__main__":
    main()
