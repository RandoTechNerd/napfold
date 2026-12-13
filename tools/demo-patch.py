# Blends a Gemini repaint (demo/layers/raw-repaint-<n>.png, from tools/demo-repaint.mjs) into demo/photo-<n>.jpg,
# only inside one box (fractions of the picture), lined up on everything outside it first and feathered at the edge,
# so the rest of the picture stays exactly as it was. The first run keeps the original as demo/layers/raw-photo-<n>.jpg
# and every run starts from that, so it can be redone. Then rebuild the layers: python -I tools/demo-layers.py <n>
#   python -I tools/demo-patch.py 0 0.60 0.58 0.79 0.80
import os, sys
import numpy as np, cv2
from PIL import Image

n = int(sys.argv[1]); x0, y0, x1, y1 = (float(v) for v in sys.argv[2:6])
keep = f"demo/layers/raw-photo-{n}.jpg"
if not os.path.exists(keep): Image.open(f"demo/photo-{n}.jpg").save(keep, quality=97)
orig = np.asarray(Image.open(keep).convert("RGB")).astype(np.float32)
H, W = orig.shape[:2]
edit = np.asarray(Image.open(f"demo/layers/raw-repaint-{n}.png").convert("RGB").resize((W, H), Image.LANCZOS)).astype(np.float32)
box = np.zeros((H, W), np.uint8); box[int(y0 * H):int(y1 * H), int(x0 * W):int(x1 * W)] = 1
# line the repaint up on what is outside the box (Gemini shifts a picture by a few pixels)
g = lambda a: cv2.cvtColor(a.astype(np.uint8), cv2.COLOR_RGB2GRAY).astype(np.float32) / 255
warp = np.eye(2, 3, dtype=np.float32)
try:
    _, warp = cv2.findTransformECC(g(orig), g(edit), warp, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6), (1 - cv2.dilate(box, np.ones((41, 41)))).astype(np.uint8), 5)
    edit = cv2.warpAffine(edit, warp, (W, H), flags=cv2.INTER_LINEAR + cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
except cv2.error as e:
    print("align: kept as is", str(e)[:60])
# the repaint's light drifts a little: match its colour to the original round the box
ring = (cv2.dilate(box, np.ones((61, 61))) > 0) & (box == 0)
for c in range(3): edit[..., c] += orig[..., c][ring].mean() - edit[..., c][ring].mean()
a = cv2.GaussianBlur(box.astype(np.float32), (0, 0), 12)[..., None]
out = np.clip(edit * a + orig * (1 - a), 0, 255).astype(np.uint8)
Image.fromarray(out).save(f"demo/photo-{n}.jpg", quality=92)
print("patched", f"demo/photo-{n}.jpg", "warp", np.round(warp, 4).tolist())
