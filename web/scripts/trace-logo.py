# Trace the Kodomare logo PNG/WEBP into per-letter SVG paths and a TS module.
# Run from the repo root:
#   uv run --with potracer --with numpy --with scipy --with pillow python web/scripts/trace-logo.py
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as nd
import potrace

ROOT = Path.cwd()
STACKED = ROOT / "art/brand/kodomare-logo-stacked.png"
WIDE = ROOT / "art/brand/kodomare-logo-wide.webp"
PLUM, BRICK = "#483650", "#A14A51"
BLUR = 8        # gaussian blur (upscaled px) to iron out pixel jitter
UP = 4            # upscale factor before tracing
ALPHAMAX = 1.3
OPTTOL = 14.0
IDS = ["k", "o1", "d", "o2", "m", "a", "r", "e"]
CHARS = dict(k="K", o1="O", d="D", o2="O", m="M", a="A", r="R", e="E")


def f1(v):
    s = f"{v:.1f}"
    return s[:-2] if s.endswith(".0") else s


def trace_mask(mask_big, ox, oy):
    """mask_big: bool array at UP scale; returns (path d string, n commands) in source px."""
    bm = potrace.Bitmap(~mask_big)
    plist = bm.trace(turdsize=60 * UP * UP // 4, turnpolicy=potrace.POTRACE_TURNPOLICY_MINORITY,
                     alphamax=ALPHAMAX, opticurve=True, opttolerance=OPTTOL)
    def P(pt):
        return f"{f1(ox + pt.x / UP)} {f1(oy + pt.y / UP)}"
    parts, n = [], 0
    for curve in plist:
        parts.append(f"M{P(curve.start_point)}"); n += 1
        for seg in curve.segments:
            if seg.is_corner:
                parts.append(f"L{P(seg.c)}L{P(seg.end_point)}"); n += 2
            else:
                parts.append(f"C{P(seg.c1)} {P(seg.c2)} {P(seg.end_point)}"); n += 1
        parts.append("Z"); n += 1
    return "".join(parts), n


def components(path):
    im = Image.open(path).convert("RGBA")
    arr = np.array(im)
    a = arr[..., 3]
    lab, n = nd.label(a > 127)
    sizes = nd.sum(a > 127, lab, range(1, n + 1))
    keep = [i + 1 for i, s in enumerate(sizes) if s > 200]
    return arr, a, lab, keep


def trace_component(a, lab, i):
    sl = nd.find_objects(lab)[i-1]
    pad = 6
    y0, y1 = max(sl[0].start - pad, 0), min(sl[0].stop + pad, a.shape[0])
    x0, x1 = max(sl[1].start - pad, 0), min(sl[1].stop + pad, a.shape[1])
    region = (lab[y0:y1, x0:x1] == i)
    near = nd.binary_dilation(region, iterations=3)
    sub = (a[y0:y1, x0:x1].astype(np.float32) * near).astype(np.uint8)
    big = Image.fromarray(sub).resize(((x1 - x0) * UP, (y1 - y0) * UP), Image.LANCZOS)
    big = big.filter(ImageFilter.GaussianBlur(BLUR))
    mask = np.array(big) >= 128
    d, n = trace_mask(mask, x0, y0)
    # mean colour -> fill
    px = region
    return d, n, (x0, y0, x1, y1)


def colour_of(arr, lab, i):
    rgb = arr[..., :3][lab == i].mean(axis=0)
    dp = np.linalg.norm(rgb - np.array([0x48, 0x36, 0x50]))
    db = np.linalg.norm(rgb - np.array([0xA1, 0x4A, 0x51]))
    return BRICK if db < dp else PLUM


def bbox_of_path(d):
    nums = [float(x) for x in __import__("re").findall(r"-?\d+(?:\.\d+)?", d)]
    xs, ys = nums[0::2], nums[1::2]
    return min(xs), min(ys), max(xs), max(ys)


def exact_bbox(a, lab, i):
    sl = nd.find_objects(lab)[i-1]
    return sl[1].start, sl[0].start, sl[1].stop, sl[0].stop


def build(path, ids_fn):
    arr, a, lab, keep = components(path)
    items = []
    for i in keep:
        d, n, _ = trace_component(a, lab, i)
        ys, xs = np.nonzero(lab == i)
        items.append(dict(i=i, d=d, n=n, fill=colour_of(arr, lab, i),
                          cx=xs.mean(), cy=ys.mean(), bbox=exact_bbox(a, lab, i)))
    items = ids_fn(items)
    allb = np.array([it["bbox"] for it in items])
    x0, y0, x1, y1 = allb[:, 0].min(), allb[:, 1].min(), allb[:, 2].max(), allb[:, 3].max()
    m = 0.04 * (x1 - x0)
    vb = (float(x0 - m), float(y0 - m), float(x1 - x0 + 2 * m), float(y1 - y0 + 2 * m))
    return items, vb, (arr, a, lab)


def stacked_ids(items):
    assert len(items) == 8, f"expected 8 pieces, got {len(items)}"
    top = sorted([it for it in items if it["cy"] < 960], key=lambda it: it["cx"])
    bot = sorted([it for it in items if it["cy"] >= 960], key=lambda it: it["cx"])
    assert len(top) == 4 and len(bot) == 4
    for it, id_ in zip(top + bot, IDS):
        it["id"] = id_
    return top + bot


def wide_ids(items):
    items = sorted(items, key=lambda it: it["cx"])
    for k, it in enumerate(items, 1):
        it["id"] = f"blob{k}"
    return items


def write_svg(out, items, vb):
    paths = "\n".join(f'  <path id="{it["id"]}" fill="{it["fill"]}" fill-rule="evenodd" d="{it["d"]}"/>' for it in items)
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{f1(vb[0])} {f1(vb[1])} {f1(vb[2])} {f1(vb[3])}">\n'
           f'  <title>Kodomare</title>\n{paths}\n</svg>\n')
    out.write_text(svg, encoding="utf-8")


def main():
    items, vb, _ = build(STACKED, stacked_ids)
    write_svg(ROOT / "art/brand/kodomare-logo-stacked.svg", items, vb)
    letters = []
    for it in items:
        bx0, by0, bx1, by1 = bbox_of_path(it["d"])
        letters.append(dict(id=it["id"], char=CHARS[it["id"]], fill=it["fill"], d=it["d"],
                            bbox=dict(x=round(bx0, 1), y=round(by0, 1), width=round(bx1 - bx0, 1), height=round(by1 - by0, 1)),
                            cx=round((bx0 + bx1) / 2, 1), cy=round((by0 + by1) / 2, 1)))
    ts = ("// Generated by web/scripts/trace-logo.py from art/brand/kodomare-logo-stacked.png. Do not edit by hand.\n"
          f"export const KODOMARE_VIEWBOX = {{ x: {f1(vb[0])}, y: {f1(vb[1])}, width: {f1(vb[2])}, height: {f1(vb[3])} }};\n"
          "export type LogoLetter = { id: 'k'|'o1'|'d'|'o2'|'m'|'a'|'r'|'e'; char: string; fill: string; d: string; "
          "bbox: { x: number; y: number; width: number; height: number }; cx: number; cy: number };\n"
          "export const KODOMARE_LETTERS: LogoLetter[] = " + json.dumps(letters, indent=2) + ";\n")
    (ROOT / "web/src/assets/kodomareLogo.ts").write_text(ts, encoding="utf-8")
    print("stacked", [(it["id"], it["n"]) for it in items], vb)

    witems, wvb, _ = build(WIDE, wide_ids)
    write_svg(ROOT / "art/brand/kodomare-logo-wide.svg", witems, wvb)
    print("wide", [(it["id"], it["n"], it["fill"], round(it["cx"])) for it in witems], wvb)


main()
