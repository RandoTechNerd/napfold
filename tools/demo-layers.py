# Turns Gemini's three edits of each demo picture (tools/demo-layers.mjs) into the turn view's layers:
#   demo/layers/back-<n>.jpg   the picture, with the plate (real background) where the building stood and the ground
#                              filled in under the things in front, so what a turn reveals was painted, not guessed
#   demo/layers/bld-<n>.webp   the building alone, cut out exactly as Gemini painted it (RGBA)
#   demo/layers/fore-<n>.webp  what stands in front of it (trees, people, cars, lamp posts), RGBA; left out if none
# Every edit is lined up with the original first (Gemini can shift or scale an edit a little), and the picture's own
# pixels are used wherever they are visible, so the still frame is the original picture.
#   python tools/demo-layers.py [n ...]
import json, os, sys
import numpy as np, cv2
from PIL import Image
from scipy import ndimage

W, H = 1600, 900
import time
STAMP = time.strftime("%Y%m%d%H%M")

def load(p):
    return np.asarray(Image.open(p).convert("RGB").resize((W, H), Image.LANCZOS)).astype(np.float32)

def keep_alpha(im):
    # 1 where the edit kept something, 0 on its flat green
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    gs = g - np.maximum(r, b)
    return np.clip((110 - gs) / 60.0, 0, 1)

def gray(im):
    return cv2.cvtColor(im.astype(np.uint8), cv2.COLOR_RGB2GRAY).astype(np.float32) / 255

def align(orig, edit, mask):
    # the affine that best lays the edit onto the original over the masked area (ECC); identity if it will not settle
    warp = np.eye(2, 3, dtype=np.float32)
    try:
        _, warp = cv2.findTransformECC(gray(orig), gray(edit), warp, cv2.MOTION_AFFINE,
                                       (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6), mask.astype(np.uint8), 5)
    except cv2.error as e:
        print("   align: kept as is", str(e)[:60])
        return edit, np.eye(2, 3, dtype=np.float32)
    out = cv2.warpAffine(edit, warp, (W, H), flags=cv2.INTER_LINEAR + cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
    return out, warp

def clean(binary, min_px):
    lab, n = ndimage.label(binary)
    if n == 0: return binary
    sizes = ndimage.sum(binary, lab, range(1, n + 1))
    keep = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= min_px])
    return keep

def mirror_fill(img, hole):
    # each row's hidden run takes the visible pixels beside it, mirrored from both sides and crossfaded across the run
    # (left edge all left, right edge all right), so a wide run has no seam where the two sides' light differs
    out = img.copy()
    for y in range(H):
        row = hole[y]
        if not row.any(): continue
        x = 0
        while x < W:
            if not row[x]: x += 1; continue
            a = x
            while x < W and row[x]: x += 1
            b = x - 1
            xs = np.arange(a, b + 1)
            # a mirror that runs off the picture stops at its edge (no sudden switch to one side partway across)
            sl, sr = np.clip(a - 1 - (xs - a), 0, W - 1), np.clip(b + 1 + (b - xs), 0, W - 1)
            okl = (a > 0) & ~row[sl]; okr = (b < W - 1) & ~row[sr]
            t = ((xs - a + 1) / (b - a + 2))[:, None]
            L = img[y, sl]; R = img[y, sr]
            mix = np.where((okl & okr)[:, None], L * (1 - t) + R * t, np.where(okl[:, None], L, R))
            any_ = okl | okr
            out[y, xs[any_]] = mix[any_]
    return out

def edge_fill(img, hole, ground, reach=48):
    # the first few dozen pixels inside a hole (all a turn ever uncovers) grow in from its edge ring by ring, each
    # pixel the mean of the filled pixels round it: the ground carries on without a mirrored copy of whatever stands
    # beside the building (a ramp wall reflected into a second wall). Deeper in, the row crossfade takes over.
    out = mirror_fill(img, hole)
    have = (~hole).astype(np.float32); val = img * have[..., None]
    # wider than tall, rows weighted to the middle: a horizon or a kerb carries on level instead of bending
    k = np.outer([0.15, 0.4, 1, 0.4, 0.15], np.ones(5)).astype(np.float32)
    for _ in range(reach):
        s = np.dstack([cv2.filter2D(val[..., c], -1, k, borderType=cv2.BORDER_CONSTANT) for c in range(3)])
        n = cv2.filter2D(have, -1, k, borderType=cv2.BORDER_CONSTANT)
        ring = (n > 0) & (have == 0)
        if not ring.any(): break
        val[ring] = s[ring] / n[ring][:, None]; have[ring] = 1
    d = cv2.distanceTransform(hole.astype(np.uint8), cv2.DIST_L2, 5)
    # only on the model's ground (a ramp wall, a kerb); sky and sea past it keep the row crossfade, so a horizon
    # stays straight instead of bending into chevrons at the building's edge
    w = (np.clip((reach - d) / (reach * 0.4), 0, 1) * cv2.GaussianBlur(ground.astype(np.float32), (0, 0), 6))[..., None]
    grown = have[..., None] > 0
    return np.where(grown, w * val + (1 - w) * out, out)

INFO = json.load(open("demo/depth.json", encoding="utf-8"))
def depth_z(f):
    a = np.asarray(Image.open(f).convert("RGBA")).astype(np.float32)
    g = (a[..., 0] + a[..., 1] / 255) / 255 if INFO.get("precise") else a[..., 0] / 255
    z = INFO["near"] + (1 - g) * (INFO["far"] - INFO["near"]); z[g <= 0.004] = 1e9
    return z
ZT, ZB = depth_z("demo/depth-turn.png"), depth_z("demo/depth-bg.png")

def house_mask(m):
    # where the model has the building (in front of the ground behind it), in picture pixels, through the same
    # picture -> depth affine the turn view uses (photos.json "align")
    h, w = ZT.shape
    u, v = np.meshgrid(np.arange(W) / (W - 1), np.arange(H) / (H - 1))
    x = np.clip(np.round((m[0] * u + m[1] * v + m[2]) * (w - 1)), 0, w - 1).astype(int)
    y = np.clip(np.round((m[3] * u + m[4] * v + m[5]) * (h - 1)), 0, h - 1).astype(int)
    # an absolute margin: at the foot of a wall the ground behind it is only centimetres further away
    return ZT[y, x] < ZB[y, x] - 0.2, ZB[y, x] < 1e8

def feather(m, r):
    return cv2.GaussianBlur(m.astype(np.float32), (0, 0), r)

photos = json.load(open("demo/photos.json", encoding="utf-8"))
want = [int(a) for a in sys.argv[1:]]
for p in photos:
    n = p["n"]
    if want and n not in want: continue
    print("layers", n, p["label"])
    orig = load(p["file"])
    matte, plate, fore = (load(f"demo/layers/raw-{k}-{n}.png") for k in ("matte", "plate", "fore"))

    # the building: line the cut-out up on its own pixels, then key out the green
    a0 = keep_alpha(matte) > 0.5
    matte, wm = align(orig, matte, ndimage.binary_erosion(a0, iterations=6))
    bld = keep_alpha(matte) > 0.5
    # glass railings and see-through windows come back green: close small gaps, fill what the outline encloses
    bld = ndimage.binary_closing(bld, structure=np.ones((9, 9)), iterations=1)
    bld = ndimage.binary_fill_holes(bld)
    # only near where the model has the building: Gemini's cut-out sometimes keeps a ramp railing or a strip of paving
    # by the walls, which would then swing with the house and tear off the ground
    hm, ground = house_mask(p["align"])
    # umbrellas, rails and the like are left out of the model's depth, so the building reaches up past it (130 px is
    # about 3 m at this size), but never down or far sideways, where the ground is
    up = hm.copy()
    for k in range(1, 131): up[:-k] |= hm[k:]
    nearb = ndimage.binary_dilation(up, iterations=14)
    bld = clean(bld & nearb, 4000)

    # what stands in front
    fa = keep_alpha(fore) > 0.5
    has_fore = fa.sum() > 600
    if has_fore:
        fore, wf = align(orig, fore, ndimage.binary_erosion(fa, iterations=2))
        fa = clean(keep_alpha(fore) > 0.5, 120)
        has_fore = fa.sum() > 600
    if not has_fore: fa = np.zeros((H, W), bool)

    # the background: the plate lined up on everything that is neither building nor in front
    bg_mask = ~ndimage.binary_dilation(bld | fa, iterations=12)
    plate, wp = align(orig, plate, bg_mask)
    # glass railings and the like come back green in the cut-out: the building's outline is its convex hull
    pts = np.argwhere(bld)[:, ::-1].astype(np.int32)
    hull = np.zeros((H, W), np.uint8); cv2.fillPoly(hull, [cv2.convexHull(pts)], 1)
    # faint glass against the sky barely differs from it, so the whole outline goes with the building: a little open
    # sky inside it turns with the house, which you cannot see, instead of a railing showing twice
    hull = ndimage.binary_dilation(hull.astype(bool), iterations=3)
    hull_in = hull & ~ndimage.binary_dilation(fa, iterations=2) & nearb
    bld = bld | hull_in
    # the plate shows where the building stood (grown a little, blended in); under the things in front the ground
    # comes from right beside them (the plate sometimes keeps a front tree, which would show twice)
    # the plate only where the building itself stood: a turn uncovers what was right behind its edge, while round it
    # the picture stays exactly as painted
    # Gemini repaints the whole plate, so its light drifts a little (a paler sky, a warmer lawn): match it to the
    # picture locally, using the difference measured all round the building and carried smoothly into its place
    M = (~ndimage.binary_dilation(bld | fa, iterations=6)).astype(np.float32)
    num = np.dstack([cv2.GaussianBlur((orig[..., c] - plate[..., c]) * M, (0, 0), 28) for c in range(3)])
    den = cv2.GaussianBlur(M, (0, 0), 28)[..., None]
    for _ in range(4):   # widen the reach into the middle of a big hole
        num, den = cv2.GaussianBlur(num, (0, 0), 40), cv2.GaussianBlur(den, (0, 0), 40)[..., None] if den.ndim == 2 else np.dstack([cv2.GaussianBlur(den[..., 0], (0, 0), 40)])
    corr = num / np.maximum(den, 1e-4)
    near = np.dstack([cv2.GaussianBlur((orig[..., c] - plate[..., c]) * M, (0, 0), 28) for c in range(3)]) / np.maximum(cv2.GaussianBlur(M, (0, 0), 28)[..., None], 1e-4)
    wnear = np.clip(cv2.GaussianBlur(M, (0, 0), 28)[..., None] * 3, 0, 1)
    plate = np.clip(plate + wnear * near + (1 - wnear) * corr, 0, 255)
    # what is really building inside that outline: where the picture differs from the empty background. Glass rails
    # tint the sky a little and stay; open sky between the rails and the pavilion matches the plate and drops out, so
    # no sky turns with the house. The back shows the plate over the whole outline, so nothing shows twice either.
    diff = np.abs(orig - plate).max(axis=2)
    diff = cv2.GaussianBlur(diff, (0, 0), 1.2)
    dmat = np.clip((diff - 14) / 22.0, 0, 1)
    solid = ndimage.binary_erosion(keep_alpha(matte) > 0.5, iterations=1)
    soft = np.maximum(feather(solid & nearb, 0.8), dmat * hull_in)
    soft = soft * (1 - feather(ndimage.binary_dilation(fa, iterations=2), 0.8))
    # specks of noise out in the open sky go; anything touching the solid building stays
    keep = clean(soft > 0.35, 60)
    soft = soft * feather(ndimage.binary_dilation(keep, iterations=2), 1.0)
    # behind the building: its whole outline (the glass rails, the umbrellas and the open sky between them too: left in
    # the back they showed twice, a second railing and bits of umbrella smeared across the sky), filled row by row
    # from the picture just left and right of it, so a turn uncovers the ground and sky carrying on from beside the
    # building. (Gemini's empty plate painted its own things there: a planter or a wall that showed as a sliver.)
    hole_b = ndimage.binary_dilation((soft > 0.05) | hull_in, iterations=3)
    back = edge_fill(orig, hole_b, ground)
    try:
        # behind the building: Gemini's own empty background (the plate), blended in so its edge takes the picture's
        # colours exactly (a seamless clone): real sea, grass and ramp behind the walls, no seam and no smear
        hm8 = ndimage.binary_dilation(hole_b, iterations=6).astype(np.uint8) * 255
        ys_, xs_ = np.nonzero(hm8); cxy = (int((xs_.min() + xs_.max() + 1) // 2), int((ys_.min() + ys_.max() + 1) // 2))
        hb = hm8 > 0   # before the clone: OpenCV changes the mask it is given
        clone = cv2.seamlessClone(np.clip(plate, 0, 255).astype(np.uint8), np.clip(back, 0, 255).astype(np.uint8), hm8.copy(), cxy, cv2.NORMAL_CLONE).astype(np.float32)
        # only where the plate agrees with the picture at the building's edge: Gemini sometimes clears more than the
        # building (the paving, a garage pit), and its lawn tinted to meet the paving shows as a grey smear. There the
        # picture's own ground carries on instead (the edge fill)
        ringb = ndimage.binary_dilation(hb, iterations=3) & ~hb
        agree = (np.abs(orig - plate).max(axis=2) < 30) & ringb
        A = cv2.GaussianBlur(agree.astype(np.float32), (0, 0), 25) / np.maximum(cv2.GaussianBlur(ringb.astype(np.float32), (0, 0), 25), 1e-3)
        A[cv2.GaussianBlur(ringb.astype(np.float32), (0, 0), 25) < 1e-3] = 1
        wpl = np.clip((A - 0.45) / 0.3, 0, 1)[..., None]
        back = np.where(hb[..., None], wpl * clone + (1 - wpl) * back, back)
    except cv2.error as e:
        print("   plate blend failed, edge fill kept:", str(e)[:60])
    hole_f = ndimage.binary_dilation(fa, iterations=4) & ~hole_b
    back = mirror_fill(back, hole_f)
    Image.fromarray(np.clip(back, 0, 255).astype(np.uint8)).save(f"demo/layers/back-{n}.jpg", quality=86)

    # the building's colour is the picture's own, except where something in front hid it: there, Gemini's finished wall
    under = ndimage.binary_dilation(fa, iterations=2)[..., None]
    rgb = np.where(under, matte, orig)
    alpha = np.clip(soft, 0, 1)
    Image.fromarray(np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8), "RGBA").save(f"demo/layers/bld-{n}.webp", quality=90, exact=True)

    # a version on each link, so a browser that saw an older cut-out fetches the new one
    entry = {"back": f"demo/layers/back-{n}.jpg?v={STAMP}", "bld": f"demo/layers/bld-{n}.webp?v={STAMP}", "fore": None}
    if has_fore:
        fal = np.clip(feather(fa, 0.8), 0, 1)
        Image.fromarray(np.dstack([orig, fal * 255]).astype(np.uint8), "RGBA").save(f"demo/layers/fore-{n}.webp", quality=90, exact=True)
        entry["fore"] = f"demo/layers/fore-{n}.webp?v={STAMP}"
    print("   building warp", np.round(wm, 4).tolist(), " plate warp", np.round(wp, 4).tolist(), " fore px", int(fa.sum()))
    p["layers"] = entry

json.dump(photos, open("demo/photos.json", "w", encoding="utf-8"), indent=1)
open("demo/photos.json", "a", encoding="utf-8").write("\n")
print("photos.json updated")
