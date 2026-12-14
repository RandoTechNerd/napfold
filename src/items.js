// The item library: things to place by hand, inside or out. Real-size block models in the same style as the
// auto-placed furniture (src/furnish.js), so they go everywhere the house goes: 3D, GLB, IFC, drawings, 3D print.
//
// An item is placed as a prop (plan.props, src/propsplan.js) with src { kind: "item", ref: <id> } and
// native [w, h, d], so the usual prop tools move, turn and resize it (resizing keeps its shape).
//
// Item frame: width along x (centred), depth along y with the BACK at y = -d/2 and the FRONT at +d/2, z up from
// the floor. Metres. Parts are boxes and upright cylinders only: every exporter already understands those.
// No DOM and no three.js here.
import { CATALOG } from "./furnish.js";

const B = (cx, cy, cz, sx, sy, sz, mat) => ({ kind: "box", c: [cx, cy, cz], s: [sx, sy, sz], mat });
const C = (cx, cy, cz, r, h, mat) => ({ kind: "cyl", c: [cx, cy, cz], r, h, mat });
const slab = (z0, w, d, t, mat, cx = 0, cy = 0) => B(cx, cy, z0 + t / 2, w, d, t, mat);
const col = (cx, cy, z0, r, h, mat) => C(cx, cy, z0 + h / 2, r, h, mat);
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
const legs = (w, d, h, t = 0.05, mat = "Wood_Oak", inset = 0.03) => CORNERS.map(([a, b]) => B(a * (w / 2 - inset - t / 2), b * (d / 2 - inset - t / 2), h / 2, t, t, h, mat));
const table = (w, d, h, mat = "Wood_Oak", leg = mat) => [slab(h - 0.04, w, d, 0.04, mat), ...legs(w, d, h - 0.04, 0.05, leg)];
const rtable = (r, h, mat = "Wood_Oak") => [col(0, 0, h - 0.04, r, 0.04, mat), col(0, 0, 0.03, 0.04, h - 0.07, "Metal_Dark"), col(0, 0, 0, r * 0.55, 0.03, "Metal_Dark")];
// a chair at (x, y); dir = where the sitter faces, [dx, dy] along one axis
const chair = (x, y, [dx, dy], mat = "Wood_Oak", seat = 0.45, s = 0.42) => [
  B(x, y, seat, s, s, 0.05, mat), B(x - dx * (s / 2 - 0.02), y - dy * (s / 2 - 0.02), seat + 0.25, dx ? 0.04 : s, dy ? 0.04 : s, 0.45, mat),
  ...CORNERS.map(([a, b]) => B(x + a * (s / 2 - 0.03), y + b * (s / 2 - 0.03), seat / 2, 0.035, 0.035, seat, mat))];
const stool = (x, y, h = 0.65, mat = "Wood_Oak") => [col(x, y, h - 0.04, 0.17, 0.04, mat), col(x, y, 0, 0.025, h - 0.04, "Metal_Dark"), col(x, y, 0, 0.15, 0.02, "Metal_Dark")];
const swivel = (x, y, [dx, dy], mat = "Fabric_Sofa") => [col(x, y, 0, 0.28, 0.04, "Metal_Dark"), col(x, y, 0.04, 0.03, 0.4, "Metal_Handle"), B(x, y, 0.47, 0.48, 0.48, 0.07, mat), B(x - dx * 0.22, y - dy * 0.22, 0.8, dx ? 0.06 : 0.46, dy ? 0.06 : 0.46, 0.6, mat)];
const sofa = (w, d, n = 2, mat = "Fabric_Sofa", cush = "Fabric_Cushion") => [
  B(0, 0.05, 0.2, w, d - 0.1, 0.4, mat), B(0, -d / 2 + 0.11, 0.55, w, 0.22, 0.6, mat),
  B(-w / 2 + 0.1, 0.05, 0.32, 0.2, d - 0.1, 0.64, mat), B(w / 2 - 0.1, 0.05, 0.32, 0.2, d - 0.1, 0.64, mat),
  ...Array.from({ length: n }, (_, i) => { const cw = (w - 0.4) / n; return B(-w / 2 + 0.2 + cw * (i + 0.5), 0.1, 0.47, cw - 0.04, d - 0.36, 0.14, cush); })];
const bed = (w, d, pillows = 2, cover = "Fabric_Throw", frame = "Wood_Oak") => [
  B(0, 0, 0.15, w, d, 0.3, frame), B(0, 0.05, 0.42, w - 0.06, d - 0.16, 0.24, "Fabric_Mattress"), B(0, -d / 2 + 0.04, 0.5, w, 0.08, 1.0, "Fabric_Headboard"),
  ...Array.from({ length: pillows }, (_, i) => { const pw = (w - 0.1) / pillows; return B(-w / 2 + 0.05 + pw * (i + 0.5), -d / 2 + 0.3, 0.6, pw - 0.1, 0.35, 0.12, "Fabric_Linen"); }),
  B(0, 0.25, 0.56, w - 0.02, d * 0.62, 0.05, cover)];
const unit = (w, d, h, mat = "Wood_White", handles = 2) => [B(0, 0, h / 2, w, d, h, mat), ...Array.from({ length: handles }, (_, i) => B(-w / 2 + (w / handles) * (i + 0.5), d / 2 + 0.006, h * 0.55, 0.012, 0.012, Math.min(0.5, h * 0.35), "Metal_Handle"))];
const shelves = (w, d, h, n = 4, mat = "Wood_Oak") => [B(-w / 2 + 0.015, 0, h / 2, 0.03, d, h, mat), B(w / 2 - 0.015, 0, h / 2, 0.03, d, h, mat), B(0, -d / 2 + 0.01, h / 2, w, 0.02, h, mat),
  ...Array.from({ length: n + 1 }, (_, i) => slab(0.04 + ((h - 0.07) / n) * i, w - 0.06, d, 0.03, mat))];
const base = (w, d, top = "Worktop_Stone", mat = "Cabinet_Grey") => [B(0, 0.03, 0.05, w, d - 0.06, 0.1, "Plinth_Dark"), B(0, 0, 0.49, w, d, 0.78, mat), slab(0.88, w + 0.02, d + 0.02, 0.04, top)];
const potted = (r, ph, lh, leaf = "Plant_Leaves", pot = "Ceramic_Pot") => [col(0, 0, 0, r, ph, pot), col(0, 0, ph, r * 1.35, lh * 0.55, leaf), col(0, 0, ph + lh * 0.5, r * 1.0, lh * 0.5, leaf)];
const conifer = (h, r) => [col(0, 0, 0, r * 0.12, h * 0.2, "Trunk_Brown"), ...[0, 1, 2, 3, 4].map((i) => col(0, 0, h * (0.15 + i * 0.17), r * (1 - i * 0.2), h * 0.18, "Leaf_Dark"))];
const roundTree = (h, r) => [col(0, 0, 0, r * 0.1, h * 0.45, "Trunk_Brown"), col(0, 0, h * 0.4, r * 0.75, h * 0.15, "Plant_Leaves"), col(0, 0, h * 0.55, r, h * 0.25, "Plant_Leaves"), col(0, 0, h * 0.8, r * 0.7, h * 0.2, "Plant_Leaves")];
const palm = (h) => [col(0, 0, 0, 0.14, h * 0.9, "Trunk_Brown"), ...[[1.5, 0.25], [0.25, 1.5]].map(([sx, sy]) => B(0, 0, h * 0.93, sx * 2, sy * 2, 0.06, "Plant_Leaves")), B(0, 0, h * 0.97, 1.5, 1.5, 0.06, "Leaf_Dark")];
const car = (w, d, h, paint, cabin = 0.55, bed = 0) => [
  B(0, 0, h * 0.36, w, d, h * 0.42, paint), bed ? B(0, d * (0.5 - cabin / 2) - d * 0.04, h * 0.78, w - 0.12, d * cabin * 0.8, h * 0.44, "Glass_Dark") : B(0, -d * 0.04, h * 0.78, w - 0.12, d * cabin, h * 0.44, "Glass_Dark"),
  bed ? B(0, d * (0.5 - cabin / 2) - d * 0.04, h - 0.03, w - 0.1, d * cabin * 0.8, 0.06, paint) : B(0, -d * 0.04, h - 0.03, w - 0.1, d * cabin, 0.06, paint),
  ...CORNERS.map(([a, b]) => B(a * (w / 2 - 0.1), b * d * 0.31, 0.33, 0.22, 0.66, 0.66, "Rubber_Black"))];
const fence = (w, h, mat = "Wood_Teak") => [B(-w / 2 + 0.05, 0, h / 2 + 0.03, 0.1, 0.1, h + 0.06, mat), B(w / 2 - 0.05, 0, h / 2 + 0.03, 0.1, 0.1, h + 0.06, mat), B(0, 0, h * 0.55, w - 0.2, 0.03, h * 0.86, mat)];
const flowers = (w, d, z, mats = ["Flower_Pink", "Flower_Yellow", "Plant_Leaves"]) => { const n = Math.max(2, Math.round(w / 0.35)); return Array.from({ length: n }, (_, i) => col(-w / 2 + (w / n) * (i + 0.5), ((i % 2) - 0.5) * d * 0.3, z, Math.min(0.16, d * 0.3), 0.22, mats[i % mats.length])); };

// extra colours the block models use (merged into the scene's palette in src/scene.js)
export const ITEM_MATERIALS = {
  Trunk_Brown: { color: "#6d4c33", rough: 0.9 }, Leaf_Dark: { color: "#33582f", rough: 0.95 }, Flower_Pink: { color: "#d9577c", rough: 0.9 }, Flower_Yellow: { color: "#e8b93a", rough: 0.9 },
  Flower_White: { color: "#f4f1ea", rough: 0.9 }, Flower_Purple: { color: "#7d5bb5", rough: 0.9 }, Soil: { color: "#4a3728", rough: 1 }, Gravel: { color: "#a8a39a", rough: 1 }, Sand: { color: "#dcc99a", rough: 1 },
  Water: { color: "#4aa3c7", rough: 0.08, opacity: 0.8 }, Glass_Dark: { color: "#27323b", rough: 0.08, metal: 0.3 }, Rubber_Black: { color: "#1b1c1e", rough: 0.9 },
  Paint_Red: { color: "#b3352c", rough: 0.35, metal: 0.3 }, Paint_Blue: { color: "#2f5d9b", rough: 0.35, metal: 0.3 }, Paint_White: { color: "#eceef0", rough: 0.35, metal: 0.2 }, Paint_Grey: { color: "#6f767d", rough: 0.35, metal: 0.4 },
  Paint_Black: { color: "#22252a", rough: 0.35, metal: 0.4 }, Paint_Green: { color: "#3f6b4d", rough: 0.4, metal: 0.2 }, Paint_Yellow: { color: "#e2b021", rough: 0.4, metal: 0.2 },
  Metal_Steel: { color: "#c3c8cc", rough: 0.3, metal: 0.85 }, Stone_Grey: { color: "#9a968e", rough: 0.9 }, Brick_Red: { color: "#9c4f3a", rough: 0.9 }, Plastic_Green: { color: "#2f6f4a", rough: 0.6 },
  Plastic_Blue: { color: "#2e6fb5", rough: 0.6 }, Plastic_Red: { color: "#c8473c", rough: 0.6 }, Plastic_Yellow: { color: "#e8c23a", rough: 0.6 }, Fabric_Beige: { color: "#cdbfa8", rough: 1 }, Fabric_Green: { color: "#56705a", rough: 1 },
  Fabric_Navy: { color: "#2d3d5c", rough: 1 }, Fabric_Terracotta: { color: "#b5694a", rough: 1 }, Fabric_Charcoal: { color: "#3b3f45", rough: 1 }, Fire_Orange: { color: "#e8782a", rough: 0.6 }, Felt_Green: { color: "#2f7a52", rough: 1 },
  Mirror: { color: "#dfe7ec", rough: 0.03, metal: 1 }, Paper_White: { color: "#fafaf7", rough: 0.9 }, Book_Mix: { color: "#7a5a48", rough: 0.9 },
};

export const CATEGORIES = [
  ["living", "Living room"], ["bedroom", "Bedroom"], ["kitchen", "Kitchen"], ["dining", "Dining"], ["bath", "Bathroom"], ["office", "Office"],
  ["storage", "Storage and laundry"], ["kids", "Kids and play"], ["decor", "Lighting and decor"], ["fitness", "Fitness and games"],
  ["plants", "Trees, shrubs and plants"], ["outdoor", "Outdoor living"], ["garden", "Garden and yard"], ["drive", "Driveway and street"],
  ["structure", "Sheds, fences and walls"], ["work", "Shop, cafe and workplace"],
];

// [id, name, category, w, d, h, parts(), search words]. `garden` items go into the garden's own lists instead
// (the 3D view draws those with real leafy crowns): garden: ["tree" | "shrub" | "bed", size].
const I = (id, name, cat, w, d, h, parts, tags = "", extra = {}) => ({ id, name, cat, w, d, h, parts, tags, ...extra });
const F = (key, cat, tags = "") => { const c = CATALOG[key]; return I(key, c.name, cat, c.w, c.d, c.h, () => c.parts(c.w, c.d), tags); };

const LIST = [
  // ---- living room
  F("sofa", "living", "couch settee"), I("sofa_2", "Loveseat", "living", 1.55, 0.9, 0.85, () => sofa(1.55, 0.9, 2), "couch two seat"),
  I("sofa_4", "Four-seat sofa", "living", 2.8, 0.95, 0.85, () => sofa(2.8, 0.95, 4, "Fabric_Beige", "Fabric_Beige"), "couch large"),
  I("sofa_l", "Corner sofa", "living", 2.7, 1.9, 0.85, () => [...sofa(2.7, 0.95, 3, "Fabric_Charcoal", "Fabric_Sofa").map((p) => ({ ...p, c: [p.c[0], p.c[1] - 0.475, p.c[2]] })), B(0.875, 0.475, 0.2, 0.95, 0.95, 0.4, "Fabric_Charcoal"), B(0.875, 0.475, 0.47, 0.9, 0.9, 0.14, "Fabric_Sofa"), B(1.25, 0.475, 0.55, 0.2, 0.95, 0.6, "Fabric_Charcoal")], "couch sectional l-shape chaise"),
  F("armchair", "living", "chair easy"), I("recliner", "Recliner", "living", 0.9, 1.0, 1.0, () => [B(0, 0.05, 0.22, 0.9, 0.9, 0.44, "Fabric_Terracotta"), B(0, -0.38, 0.65, 0.9, 0.24, 0.7, "Fabric_Terracotta"), B(-0.37, 0.05, 0.35, 0.16, 0.9, 0.7, "Fabric_Terracotta"), B(0.37, 0.05, 0.35, 0.16, 0.9, 0.7, "Fabric_Terracotta")], "chair lazy"),
  I("ottoman", "Ottoman", "living", 0.7, 0.7, 0.42, () => [B(0, 0, 0.23, 0.7, 0.7, 0.38, "Fabric_Sofa"), ...legs(0.7, 0.7, 0.05, 0.05, "Wood_Walnut")], "footstool pouffe"),
  I("beanbag", "Bean bag", "living", 0.9, 0.9, 0.6, () => [col(0, 0, 0, 0.45, 0.3, "Fabric_Green"), col(0, 0, 0.3, 0.36, 0.2, "Fabric_Green"), col(0, 0, 0.5, 0.22, 0.1, "Fabric_Green")], "seat"),
  F("coffee_table", "living"), I("coffee_round", "Round coffee table", "living", 0.9, 0.9, 0.42, () => rtable(0.45, 0.42, "Wood_Walnut")),
  I("side_table", "Side table", "living", 0.45, 0.45, 0.55, () => rtable(0.225, 0.55, "Wood_Oak"), "end table"),
  F("tv_unit", "living", "television media"), I("tv_wall", "Wall TV", "living", 1.45, 0.08, 1.7, () => [B(0, 0, 1.3, 1.45, 0.05, 0.82, "Screen_Black")], "television flat screen"),
  I("bookcase", "Bookcase", "living", 0.9, 0.32, 1.9, () => [...shelves(0.9, 0.32, 1.9, 5), ...[0, 1, 2, 3, 4].map((i) => B(-0.05 + (i % 2) * 0.1, 0.02, 0.2 + i * 0.366, 0.66, 0.2, 0.24, "Book_Mix"))], "books shelves library"),
  I("bookcase_low", "Low bookcase", "living", 1.2, 0.32, 0.9, () => shelves(1.2, 0.32, 0.9, 2), "shelves"),
  I("fireplace", "Fireplace", "living", 1.4, 0.4, 1.15, () => [B(0, 0, 0.55, 1.4, 0.4, 1.1, "Wall_Plaster"), B(0, 0.17, 0.4, 0.75, 0.08, 0.62, "Plinth_Dark"), B(0, 0.19, 0.2, 0.5, 0.05, 0.2, "Fire_Orange"), slab(1.1, 1.55, 0.46, 0.06, "Stone_Sill")], "hearth mantel stove"),
  I("wood_stove", "Wood stove", "living", 0.6, 0.5, 2.3, () => [B(0, 0, 0.45, 0.6, 0.5, 0.7, "Paint_Black"), ...legs(0.6, 0.5, 0.1, 0.05, "Paint_Black"), B(0, 0.255, 0.45, 0.36, 0.01, 0.34, "Fire_Orange"), col(0, -0.1, 0.8, 0.07, 1.5, "Paint_Black")], "burner log fire"),
  F("rug", "living", "carpet"), I("rug_round", "Round rug", "living", 1.8, 1.8, 0.01, () => [col(0, 0, 0.004, 0.9, 0.008, "Fabric_Terracotta")], "carpet", { flat: true }),
  I("rug_runner", "Runner rug", "living", 0.8, 2.4, 0.01, () => [B(0, 0, 0.008, 0.8, 2.4, 0.008, "Fabric_Navy")], "carpet hall", { flat: true }),
  I("piano_upright", "Upright piano", "living", 1.5, 0.6, 1.25, () => [B(0, -0.1, 0.62, 1.5, 0.4, 1.25, "Paint_Black"), B(0, 0.18, 0.7, 1.4, 0.24, 0.1, "Paint_Black"), B(0, 0.2, 0.76, 1.25, 0.16, 0.02, "Paper_White"), B(0, 0.55, 0.25, 0.7, 0.34, 0.5, "Paint_Black")], "music keyboard"),
  I("piano_grand", "Grand piano", "living", 1.5, 2.0, 1.0, () => [B(0, -0.1, 0.85, 1.5, 1.8, 0.3, "Paint_Black"), B(0, 0.85, 0.74, 1.3, 0.16, 0.02, "Paper_White"), ...legs(1.5, 1.8, 0.7, 0.08, "Paint_Black", 0.1), B(0, 1.25, 0.25, 0.8, 0.36, 0.5, "Paint_Black")], "music"),
  F("console", "living", "hall table entry"),
  // ---- bedroom
  F("bed_double", "bedroom"), F("bed_single", "bedroom", "twin"),
  I("bed_king", "King bed", "bedroom", 1.95, 2.1, 1.0, () => bed(1.95, 2.1, 2, "Fabric_Navy"), "large double"),
  I("bed_queen", "Queen bed", "bedroom", 1.55, 2.1, 1.0, () => bed(1.55, 2.1, 2, "Fabric_Green", "Wood_Walnut")),
  I("bunk_bed", "Bunk bed", "bedroom", 1.0, 2.05, 1.7, () => [...legs(1.0, 2.05, 1.7, 0.07, "Wood_Oak", 0), B(0, 0, 0.3, 0.95, 2.0, 0.1, "Wood_Oak"), B(0, 0, 0.42, 0.9, 1.95, 0.16, "Fabric_Mattress"), B(0, 0, 1.25, 0.95, 2.0, 0.1, "Wood_Oak"), B(0, 0, 1.37, 0.9, 1.95, 0.16, "Fabric_Mattress"), B(0.47, 0, 1.55, 0.03, 2.0, 0.1, "Wood_Oak"), B(0, 0.25, 0.5, 0.9, 1.3, 0.04, "Fabric_Throw"), B(0, 0.25, 1.47, 0.9, 1.3, 0.04, "Plastic_Red")], "kids loft"),
  I("crib", "Crib", "bedroom", 0.7, 1.35, 0.95, () => [...legs(0.7, 1.35, 0.95, 0.05, "Wood_White", 0), B(0, 0, 0.4, 0.64, 1.3, 0.12, "Fabric_Mattress"), B(-0.335, 0, 0.7, 0.02, 1.3, 0.45, "Wood_White"), B(0.335, 0, 0.7, 0.02, 1.3, 0.45, "Wood_White"), B(0, -0.66, 0.7, 0.64, 0.02, 0.45, "Wood_White"), B(0, 0.66, 0.7, 0.64, 0.02, 0.45, "Wood_White")], "cot baby nursery"),
  I("daybed", "Daybed", "bedroom", 2.0, 0.95, 0.8, () => [B(0, 0, 0.18, 2.0, 0.95, 0.36, "Wood_White"), B(0, 0.03, 0.44, 1.9, 0.85, 0.18, "Fabric_Mattress"), B(0, -0.44, 0.6, 2.0, 0.07, 0.5, "Wood_White"), B(-0.97, 0, 0.55, 0.06, 0.95, 0.4, "Wood_White"), B(0.97, 0, 0.55, 0.06, 0.95, 0.4, "Wood_White")], "guest sofa bed"),
  F("nightstand", "bedroom", "bedside"), F("wardrobe", "bedroom", "closet armoire"),
  I("wardrobe_3", "Three-door wardrobe", "bedroom", 1.5, 0.6, 2.1, () => unit(1.5, 0.6, 2.1, "Wood_White", 3), "closet armoire"),
  I("dresser", "Dresser", "bedroom", 1.2, 0.5, 0.85, () => [B(0, 0, 0.45, 1.2, 0.5, 0.8, "Wood_Oak"), ...[0, 1, 2].flatMap((i) => [B(-0.3, 0.256, 0.2 + i * 0.25, 0.12, 0.012, 0.02, "Metal_Handle"), B(0.3, 0.256, 0.2 + i * 0.25, 0.12, 0.012, 0.02, "Metal_Handle")]), ...legs(1.2, 0.5, 0.05, 0.05, "Wood_Oak")], "chest drawers"),
  I("tallboy", "Tall chest of drawers", "bedroom", 0.7, 0.45, 1.25, () => [B(0, 0, 0.63, 0.7, 0.45, 1.25, "Wood_Walnut"), ...[0, 1, 2, 3, 4].map((i) => B(0, 0.231, 0.15 + i * 0.24, 0.14, 0.012, 0.02, "Metal_Handle"))], "drawers"),
  I("vanity", "Dressing table", "bedroom", 1.0, 0.45, 1.4, () => [...table(1.0, 0.45, 0.76, "Wood_White"), B(0, -0.2, 1.1, 0.6, 0.03, 0.6, "Mirror"), ...stool(0, 0.45, 0.45, "Fabric_Beige")], "makeup mirror"),
  I("mirror_floor", "Floor mirror", "bedroom", 0.6, 0.1, 1.7, () => [B(0, 0, 0.85, 0.6, 0.04, 1.7, "Wood_Oak"), B(0, 0.022, 0.85, 0.52, 0.005, 1.6, "Mirror")], "full length"),
  I("clothes_rail", "Clothes rail", "bedroom", 1.2, 0.45, 1.6, () => [B(-0.58, 0, 0.8, 0.03, 0.03, 1.6, "Metal_Dark"), B(0.58, 0, 0.8, 0.03, 0.03, 1.6, "Metal_Dark"), B(0, 0, 1.58, 1.2, 0.03, 0.03, "Metal_Dark"), B(-0.58, 0, 0.02, 0.04, 0.45, 0.04, "Metal_Dark"), B(0.58, 0, 0.02, 0.04, 0.45, 0.04, "Metal_Dark"), B(0, 0, 1.1, 0.9, 0.4, 0.85, "Fabric_Beige")], "hanging rack"),
  I("bench_bed", "End-of-bed bench", "bedroom", 1.3, 0.4, 0.45, () => [B(0, 0, 0.38, 1.3, 0.4, 0.12, "Fabric_Beige"), ...legs(1.3, 0.4, 0.32, 0.04, "Wood_Walnut")], "seat"),
  // ---- kitchen
  I("k_base", "Base cabinet", "kitchen", 0.6, 0.62, 0.92, () => base(0.6, 0.62), "cupboard counter worktop"),
  I("k_base_long", "Counter run, 2.4 m", "kitchen", 2.4, 0.62, 0.92, () => base(2.4, 0.62), "cupboard worktop"),
  I("k_sink", "Sink unit", "kitchen", 1.0, 0.62, 1.15, () => [...base(1.0, 0.62), B(0, 0, 0.915, 0.55, 0.4, 0.012, "Metal_Steel"), col(0, -0.24, 0.92, 0.015, 0.22, "Metal_Steel"), B(0, -0.16, 1.13, 0.025, 0.18, 0.025, "Metal_Steel")], "basin tap"),
  I("k_island", "Kitchen island", "kitchen", 1.8, 0.95, 0.92, () => [B(0, 0, 0.05, 1.7, 0.8, 0.1, "Plinth_Dark"), B(0, 0, 0.49, 1.8, 0.9, 0.78, "Wood_Walnut"), slab(0.88, 1.9, 1.0, 0.04, "Worktop_Stone")], "counter breakfast"),
  I("k_island_stools", "Island with 3 stools", "kitchen", 1.8, 1.45, 0.92, () => [B(0, -0.25, 0.49, 1.8, 0.75, 0.78, "Cabinet_Grey"), slab(0.88, 1.9, 1.0, 0.04, "Worktop_Stone", 0, -0.15), ...[-0.6, 0, 0.6].flatMap((x) => stool(x, 0.5, 0.65))], "breakfast bar"),
  I("k_wall", "Wall cabinet", "kitchen", 0.8, 0.35, 2.1, () => [B(0, 0, 1.75, 0.8, 0.35, 0.7, "Cabinet_Grey"), B(-0.2, 0.181, 1.5, 0.012, 0.012, 0.14, "Metal_Handle"), B(0.2, 0.181, 1.5, 0.012, 0.012, 0.14, "Metal_Handle")], "cupboard upper"),
  I("k_tall", "Pantry cabinet", "kitchen", 0.6, 0.6, 2.1, () => unit(0.6, 0.6, 2.1, "Cabinet_Grey", 1), "larder tall cupboard"),
  I("fridge", "Fridge freezer", "kitchen", 0.7, 0.7, 1.8, () => [B(0, 0, 0.9, 0.7, 0.68, 1.8, "Metal_Steel"), B(-0.28, 0.345, 1.25, 0.02, 0.02, 0.6, "Metal_Dark"), B(-0.28, 0.345, 0.45, 0.02, 0.02, 0.35, "Metal_Dark"), B(0, 0.341, 0.72, 0.7, 0.004, 0.01, "Metal_Dark")], "refrigerator"),
  I("fridge_us", "Double-door fridge", "kitchen", 0.92, 0.75, 1.8, () => [B(0, 0, 0.9, 0.92, 0.73, 1.8, "Metal_Steel"), B(-0.03, 0.37, 1.0, 0.02, 0.02, 0.9, "Metal_Dark"), B(0.03, 0.37, 1.0, 0.02, 0.02, 0.9, "Metal_Dark"), B(0, 0.366, 0.9, 0.004, 0.004, 1.8, "Metal_Dark")], "refrigerator american french door"),
  I("range", "Range cooker", "kitchen", 0.76, 0.66, 0.95, () => [B(0, 0, 0.45, 0.76, 0.64, 0.9, "Metal_Steel"), B(0, 0.322, 0.4, 0.6, 0.006, 0.42, "Glass_Dark"), B(0, 0.33, 0.68, 0.6, 0.02, 0.02, "Metal_Dark"), ...CORNERS.map(([a, b]) => col(a * 0.19, b * 0.15, 0.9, 0.09, 0.015, "Plinth_Dark")), B(0, -0.3, 0.98, 0.76, 0.04, 0.12, "Metal_Steel")], "stove oven hob"),
  I("range_hood", "Range hood", "kitchen", 0.76, 0.5, 2.3, () => [B(0, -0.05, 1.72, 0.76, 0.5, 0.1, "Metal_Steel"), B(0, -0.13, 2.05, 0.3, 0.28, 0.56, "Metal_Steel")], "extractor"),
  I("dishwasher", "Dishwasher", "kitchen", 0.6, 0.6, 0.85, () => [B(0, 0, 0.43, 0.6, 0.58, 0.85, "Metal_Steel"), B(0, 0.295, 0.75, 0.45, 0.02, 0.02, "Metal_Dark")]),
  I("microwave", "Microwave on a cart", "kitchen", 0.6, 0.45, 1.2, () => [...shelves(0.6, 0.45, 0.9, 2, "Wood_Oak"), B(0, 0, 1.05, 0.5, 0.38, 0.3, "Metal_Steel"), B(-0.05, 0.192, 1.05, 0.32, 0.004, 0.2, "Glass_Dark")], "trolley"),
  I("bar_stool", "Bar stool", "kitchen", 0.38, 0.38, 0.7, () => stool(0, 0, 0.7), "counter seat"),
  I("bar_cart", "Bar cart", "kitchen", 0.75, 0.42, 0.85, () => [slab(0.8, 0.75, 0.42, 0.03, "Wood_Walnut"), slab(0.3, 0.75, 0.42, 0.03, "Wood_Walnut"), ...legs(0.75, 0.42, 0.82, 0.025, "Copper", 0), col(-0.2, 0, 0.83, 0.04, 0.26, "Glass_Dark"), col(0, 0.05, 0.83, 0.035, 0.22, "Glass")], "drinks trolley"),
  I("trash_kitchen", "Kitchen bin", "kitchen", 0.36, 0.36, 0.65, () => [col(0, 0, 0, 0.17, 0.62, "Metal_Steel"), col(0, 0, 0.62, 0.175, 0.03, "Plinth_Dark")], "trash can rubbish"),
  // ---- dining
  F("dining", "dining"), I("dining_6", "Dining table + 6 chairs", "dining", 1.9, 1.9, 0.92, () => [...table(1.9, 0.95, 0.76), ...[-0.6, 0, 0.6].flatMap((x) => [...chair(x, -0.7, [0, 1]), ...chair(x, 0.7, [0, -1])])], "set"),
  I("dining_8", "Dining table + 8 chairs", "dining", 3.3, 2.0, 0.92, () => [...table(2.4, 1.0, 0.76, "Wood_Walnut"), ...[-0.8, 0, 0.8].flatMap((x) => [...chair(x, -0.72, [0, 1], "Wood_Walnut"), ...chair(x, 0.72, [0, -1], "Wood_Walnut")]), ...chair(-1.42, 0, [1, 0], "Wood_Walnut"), ...chair(1.42, 0, [-1, 0], "Wood_Walnut")], "set large"),
  I("dining_round", "Round table + 4 chairs", "dining", 2.0, 2.0, 0.92, () => [...rtable(0.55, 0.76), ...chair(0, -0.78, [0, 1]), ...chair(0, 0.78, [0, -1]), ...chair(-0.78, 0, [1, 0]), ...chair(0.78, 0, [-1, 0])], "set"),
  I("table_only", "Table", "dining", 1.6, 0.85, 0.76, () => table(1.6, 0.85, 0.76)), I("chair_dining", "Dining chair", "dining", 0.45, 0.45, 0.92, () => chair(0, 0, [0, 1]), "seat"),
  I("bench_dining", "Dining bench", "dining", 1.4, 0.36, 0.46, () => [slab(0.42, 1.4, 0.36, 0.04, "Wood_Oak"), ...legs(1.4, 0.36, 0.42, 0.05)], "seat"),
  I("sideboard", "Sideboard", "dining", 1.6, 0.45, 0.8, () => [...unit(1.6, 0.45, 0.7, "Wood_Walnut", 4).map((p) => ({ ...p, c: [p.c[0], p.c[1], p.c[2] + 0.1] })), ...legs(1.6, 0.45, 0.1, 0.04, "Wood_Walnut")], "buffet credenza"),
  I("china_cabinet", "Display cabinet", "dining", 1.0, 0.42, 1.9, () => [B(0, 0, 0.4, 1.0, 0.42, 0.8, "Wood_Walnut"), ...shelves(1.0, 0.4, 1.1, 3, "Wood_Walnut").map((p) => ({ ...p, c: [p.c[0], p.c[1], p.c[2] + 0.8] })), B(0, 0.2, 1.35, 0.94, 0.01, 1.04, "Glass")], "glass hutch"),
  I("high_chair", "High chair", "dining", 0.55, 0.6, 0.95, () => [...legs(0.55, 0.6, 0.55, 0.035, "Wood_White", 0), B(0, 0, 0.57, 0.36, 0.36, 0.04, "Wood_White"), B(0, -0.17, 0.78, 0.36, 0.03, 0.36, "Wood_White"), B(0, 0.22, 0.72, 0.46, 0.26, 0.025, "Paper_White")], "baby"),
  // ---- bathroom
  I("bathtub", "Bathtub", "bath", 0.75, 1.7, 0.58, () => [B(0, 0, 0.28, 0.75, 1.7, 0.56, "Ceramic_White"), B(0, 0.04, 0.5, 0.6, 1.45, 0.1, "Water"), col(0, -0.78, 0.56, 0.02, 0.14, "Metal_Steel")], "bath tub"),
  I("bathtub_free", "Freestanding tub", "bath", 0.8, 1.7, 0.6, () => [B(0, 0, 0.33, 0.72, 1.6, 0.5, "Ceramic_White"), B(0, 0, 0.59, 0.8, 1.7, 0.03, "Ceramic_White"), B(0, 0, 0.56, 0.6, 1.45, 0.05, "Water"), ...legs(0.7, 1.5, 0.08, 0.06, "Copper", 0)], "bath clawfoot"),
  I("shower", "Shower enclosure", "bath", 0.9, 0.9, 2.0, () => [slab(0, 0.9, 0.9, 0.06, "Ceramic_White"), B(0.445, 0, 1.03, 0.01, 0.9, 1.94, "Glass"), B(0, 0.445, 1.03, 0.9, 0.01, 1.94, "Glass"), col(-0.38, -0.38, 0.06, 0.012, 1.9, "Metal_Steel"), col(-0.28, -0.28, 1.95, 0.1, 0.02, "Metal_Steel")], "cubicle"),
  I("shower_walkin", "Walk-in shower", "bath", 1.4, 0.9, 2.0, () => [slab(0, 1.4, 0.9, 0.04, "Stone_Sill"), B(0.2, 0.445, 1.02, 1.0, 0.01, 1.96, "Glass"), col(-0.6, -0.38, 0.04, 0.012, 1.9, "Metal_Steel"), col(-0.5, -0.28, 1.95, 0.12, 0.02, "Metal_Steel")], "wet room"),
  I("toilet", "Toilet", "bath", 0.38, 0.68, 0.78, () => [B(0, -0.24, 0.6, 0.38, 0.18, 0.36, "Ceramic_White"), col(0, 0.08, 0, 0.14, 0.38, "Ceramic_White"), B(0, 0.08, 0.4, 0.36, 0.44, 0.04, "Ceramic_White")], "wc loo"),
  I("basin_ped", "Pedestal basin", "bath", 0.55, 0.45, 0.9, () => [col(0, -0.05, 0, 0.09, 0.7, "Ceramic_White"), B(0, 0, 0.78, 0.55, 0.45, 0.16, "Ceramic_White"), col(0, -0.17, 0.86, 0.012, 0.12, "Metal_Steel")], "sink washbasin"),
  I("vanity_unit", "Vanity unit", "bath", 0.8, 0.48, 0.88, () => [B(0, 0, 0.5, 0.8, 0.46, 0.6, "Wood_Oak"), slab(0.8, 0.82, 0.48, 0.04, "Ceramic_White"), B(0, 0.03, 0.845, 0.45, 0.3, 0.01, "Stone_Sill"), col(0, -0.17, 0.84, 0.012, 0.14, "Metal_Steel")], "sink basin cabinet"),
  I("vanity_double", "Double vanity", "bath", 1.5, 0.5, 0.88, () => [B(0, 0, 0.5, 1.5, 0.48, 0.6, "Wood_Walnut"), slab(0.8, 1.52, 0.5, 0.04, "Worktop_Stone"), ...[-0.38, 0.38].flatMap((x) => [B(x, 0.03, 0.845, 0.42, 0.3, 0.01, "Ceramic_White"), col(x, -0.18, 0.84, 0.012, 0.14, "Metal_Steel")])], "sink basin twin"),
  I("bath_mirror", "Wall mirror", "bath", 0.7, 0.05, 1.9, () => [B(0, 0, 1.5, 0.7, 0.03, 0.8, "Mirror")], "cabinet"),
  I("towel_rail", "Heated towel rail", "bath", 0.5, 0.1, 1.3, () => [B(-0.24, 0, 0.75, 0.025, 0.03, 1.1, "Metal_Steel"), B(0.24, 0, 0.75, 0.025, 0.03, 1.1, "Metal_Steel"), ...[0, 1, 2, 3, 4, 5].map((i) => B(0, 0, 0.3 + i * 0.19, 0.5, 0.02, 0.02, "Metal_Steel"))], "radiator"),
  I("bidet", "Bidet", "bath", 0.37, 0.58, 0.4, () => [col(0, 0.05, 0, 0.15, 0.36, "Ceramic_White"), B(0, 0, 0.38, 0.36, 0.56, 0.04, "Ceramic_White")]),
  I("laundry_basket", "Laundry basket", "bath", 0.45, 0.45, 0.6, () => [col(0, 0, 0, 0.21, 0.58, "Fabric_Beige")], "hamper"),
  // ---- office
  F("desk", "office"), I("desk_l", "Corner desk", "office", 1.6, 1.4, 0.75, () => [slab(0.71, 1.6, 0.65, 0.04, "Wood_Oak", 0, -0.375), slab(0.71, 0.65, 0.75, 0.04, "Wood_Oak", -0.475, 0.325), B(0.77, -0.375, 0.36, 0.04, 0.6, 0.71, "Metal_Dark"), B(-0.77, 0, 0.36, 0.04, 1.3, 0.71, "Metal_Dark"), ...swivel(0.2, 0.25, [0, -1])], "l-shape workstation"),
  I("desk_standing", "Standing desk", "office", 1.4, 0.7, 1.1, () => [slab(1.06, 1.4, 0.7, 0.04, "Wood_Oak"), B(-0.55, 0, 0.53, 0.07, 0.07, 1.06, "Metal_White"), B(0.55, 0, 0.53, 0.07, 0.07, 1.06, "Metal_White"), B(-0.55, 0, 0.015, 0.08, 0.65, 0.03, "Metal_White"), B(0.55, 0, 0.015, 0.08, 0.65, 0.03, "Metal_White"), B(0, -0.2, 1.32, 0.6, 0.03, 0.36, "Screen_Black")], "sit stand"),
  I("office_chair", "Office chair", "office", 0.6, 0.6, 1.1, () => swivel(0, 0, [0, 1]), "swivel task"),
  I("monitor_desk", "Desk with two screens", "office", 1.6, 1.3, 1.2, () => [...table(1.6, 0.75, 0.74, "Wood_White", "Metal_Dark").map((p) => ({ ...p, c: [p.c[0], p.c[1] - 0.27, p.c[2]] })), B(-0.3, -0.45, 1.0, 0.55, 0.03, 0.34, "Screen_Black"), B(0.3, -0.45, 1.0, 0.55, 0.03, 0.34, "Screen_Black"), ...swivel(0, 0.35, [0, -1])], "computer workstation"),
  I("filing", "Filing cabinet", "office", 0.47, 0.62, 1.32, () => [B(0, 0, 0.66, 0.47, 0.62, 1.32, "Metal_White"), ...[0, 1, 2, 3].map((i) => B(0, 0.316, 0.25 + i * 0.32, 0.16, 0.012, 0.02, "Metal_Handle"))], "drawers"),
  I("meeting_table", "Meeting table + 6 chairs", "office", 2.4, 2.1, 1.1, () => [slab(0.7, 2.4, 1.1, 0.04, "Wood_Walnut"), B(-0.8, 0, 0.35, 0.08, 0.7, 0.7, "Metal_Dark"), B(0.8, 0, 0.35, 0.08, 0.7, 0.7, "Metal_Dark"), ...[-0.75, 0, 0.75].flatMap((x) => [...swivel(x, -0.8, [0, 1]), ...swivel(x, 0.8, [0, -1])])], "conference boardroom"),
  I("whiteboard", "Whiteboard", "office", 1.8, 0.06, 2.0, () => [B(0, 0, 1.4, 1.8, 0.03, 1.2, "Paper_White"), B(0, 0.02, 0.8, 1.8, 0.06, 0.02, "Metal_Steel")]),
  I("printer_stand", "Printer on a stand", "office", 0.6, 0.5, 1.0, () => [B(0, 0, 0.35, 0.6, 0.5, 0.7, "Wood_White"), B(0, 0, 0.85, 0.5, 0.42, 0.3, "Paint_Grey")], "copier"),
  I("reception_desk", "Reception desk", "work", 2.2, 0.8, 1.1, () => [B(0, 0.25, 0.55, 2.2, 0.3, 1.1, "Wood_Walnut"), slab(0.72, 2.2, 0.55, 0.04, "Wood_White", 0, -0.12), B(-1.07, -0.1, 0.37, 0.06, 0.6, 0.74, "Wood_Walnut"), B(1.07, -0.1, 0.37, 0.06, 0.6, 0.74, "Wood_Walnut")], "front counter lobby"),
  // ---- storage and laundry
  I("washer", "Washing machine", "storage", 0.6, 0.6, 0.85, () => [B(0, 0, 0.43, 0.6, 0.58, 0.85, "Metal_White"), B(0, 0.292, 0.45, 0.36, 0.006, 0.36, "Glass_Dark")], "laundry"),
  I("dryer", "Dryer", "storage", 0.6, 0.6, 0.85, () => [B(0, 0, 0.43, 0.6, 0.58, 0.85, "Metal_White"), B(0, 0.292, 0.45, 0.36, 0.006, 0.36, "Glass_Dark")], "tumble laundry"),
  I("washer_stack", "Stacked washer and dryer", "storage", 0.6, 0.6, 1.72, () => [B(0, 0, 0.43, 0.6, 0.58, 0.85, "Metal_White"), B(0, 0, 1.29, 0.6, 0.58, 0.85, "Metal_White"), B(0, 0.292, 0.45, 0.36, 0.006, 0.36, "Glass_Dark"), B(0, 0.292, 1.3, 0.36, 0.006, 0.36, "Glass_Dark")], "laundry"),
  I("laundry_sink", "Utility sink", "storage", 0.6, 0.55, 0.9, () => [B(0, 0, 0.7, 0.6, 0.55, 0.3, "Ceramic_White"), ...legs(0.6, 0.55, 0.55, 0.04, "Metal_Steel"), col(0, -0.22, 0.85, 0.012, 0.18, "Metal_Steel")], "laundry tub"),
  I("water_heater", "Water heater", "storage", 0.6, 0.6, 1.5, () => [col(0, 0, 0.05, 0.28, 1.4, "Metal_White"), col(0.1, 0, 1.45, 0.02, 0.2, "Copper"), col(-0.1, 0, 1.45, 0.02, 0.2, "Copper")], "boiler tank cylinder"),
  I("furnace", "Furnace", "storage", 0.55, 0.75, 1.5, () => [B(0, 0, 0.65, 0.55, 0.75, 1.3, "Paint_Grey"), B(0, 0, 1.45, 0.4, 0.5, 0.3, "Metal_Corrugated")], "hvac heating"),
  I("shelf_metal", "Metal shelving", "storage", 1.2, 0.45, 1.8, () => [...legs(1.2, 0.45, 1.8, 0.03, "Metal_Steel", 0), ...[0, 1, 2, 3, 4].map((i) => slab(0.1 + i * 0.42, 1.2, 0.45, 0.025, "Metal_Steel")), B(-0.3, 0, 0.26, 0.4, 0.34, 0.26, "Fabric_Beige"), B(0.25, 0, 0.67, 0.5, 0.34, 0.24, "Plastic_Blue")], "garage rack"),
  I("coat_rack", "Coat stand", "storage", 0.5, 0.5, 1.75, () => [col(0, 0, 0, 0.2, 0.03, "Wood_Walnut"), col(0, 0, 0.03, 0.02, 1.7, "Wood_Walnut"), B(0, 0, 1.6, 0.4, 0.02, 0.02, "Wood_Walnut"), B(0, 0, 1.6, 0.02, 0.4, 0.02, "Wood_Walnut")], "hall hooks"),
  I("shoe_rack", "Shoe rack", "storage", 0.8, 0.3, 0.5, () => [...legs(0.8, 0.3, 0.5, 0.025, "Wood_Oak", 0), slab(0.1, 0.8, 0.3, 0.02, "Wood_Oak"), slab(0.3, 0.8, 0.3, 0.02, "Wood_Oak"), slab(0.48, 0.8, 0.3, 0.02, "Wood_Oak")], "hall"),
  I("workbench", "Workbench", "storage", 1.8, 0.65, 0.92, () => [slab(0.86, 1.8, 0.65, 0.06, "Wood_Oak"), ...legs(1.8, 0.65, 0.86, 0.08, "Wood_Oak"), slab(0.2, 1.6, 0.5, 0.03, "Wood_Oak"), B(0.6, 0.1, 1.0, 0.3, 0.2, 0.16, "Paint_Red")], "garage tools"),
  I("tool_chest", "Tool chest", "storage", 0.7, 0.45, 1.0, () => [B(0, 0, 0.5, 0.7, 0.45, 0.9, "Paint_Red"), ...[0, 1, 2, 3, 4].map((i) => B(0, 0.228, 0.2 + i * 0.16, 0.5, 0.008, 0.015, "Metal_Steel"))], "garage"),
  I("moving_boxes", "Stack of boxes", "storage", 0.9, 0.5, 0.9, () => [B(-0.2, 0, 0.2, 0.5, 0.45, 0.4, "Fabric_Beige"), B(0.25, 0, 0.15, 0.36, 0.36, 0.3, "Fabric_Beige"), B(-0.18, 0, 0.58, 0.42, 0.4, 0.36, "Fabric_Beige")], "cardboard storage"),
  // ---- kids and play
  I("toy_chest", "Toy chest", "kids", 0.8, 0.45, 0.5, () => [B(0, 0, 0.23, 0.8, 0.45, 0.46, "Plastic_Blue"), slab(0.46, 0.82, 0.47, 0.04, "Plastic_Yellow")], "box"),
  I("kids_table", "Kids table + 2 chairs", "kids", 1.3, 0.6, 0.55, () => [...table(0.6, 0.6, 0.5, "Plastic_Yellow", "Wood_Oak"), ...chair(-0.48, 0, [1, 0], "Plastic_Red", 0.28, 0.3), ...chair(0.48, 0, [-1, 0], "Plastic_Blue", 0.28, 0.3)], "play"),
  I("play_kitchen", "Play kitchen", "kids", 0.9, 0.35, 1.0, () => [B(0, 0, 0.3, 0.9, 0.35, 0.6, "Plastic_Red"), B(0, -0.12, 0.8, 0.9, 0.1, 0.4, "Paper_White")], "toy"),
  I("teepee", "Play tent", "kids", 1.1, 1.1, 1.4, () => [col(0, 0, 0, 0.55, 0.4, "Fabric_Beige"), col(0, 0, 0.4, 0.4, 0.4, "Fabric_Beige"), col(0, 0, 0.8, 0.24, 0.35, "Fabric_Beige"), col(0, 0, 1.15, 0.08, 0.25, "Wood_Oak")], "teepee tipi"),
  I("swing_set", "Swing set", "kids", 3.0, 2.0, 2.2, () => [B(0, 0, 2.15, 3.0, 0.1, 0.1, "Wood_Teak"), ...[[-1.45, -0.9], [-1.45, 0.9], [1.45, -0.9], [1.45, 0.9]].map(([x, y]) => B(x, y * 0.5, 1.07, 0.1, 0.1, 2.15, "Wood_Teak")), ...[-0.6, 0.6].flatMap((x) => [B(x, 0, 0.5, 0.45, 0.18, 0.04, "Plastic_Red"), B(x - 0.2, 0, 1.3, 0.015, 0.015, 1.6, "Metal_Dark"), B(x + 0.2, 0, 1.3, 0.015, 0.015, 1.6, "Metal_Dark")])], "playground garden"),
  I("slide", "Slide", "kids", 0.7, 2.6, 1.6, () => [B(0, -1.1, 0.75, 0.6, 0.5, 0.06, "Wood_Teak"), ...legs(0.6, 0.5, 0.75, 0.06, "Wood_Teak", 0).map((p) => ({ ...p, c: [p.c[0], p.c[1] - 1.1, p.c[2]] })), ...[0, 1, 2, 3, 4].map((i) => B(0, -0.7 + i * 0.42, 0.66 - i * 0.15, 0.5, 0.44, 0.06, "Plastic_Yellow")), B(0, -1.33, 1.2, 0.6, 0.04, 0.8, "Wood_Teak")], "playground garden"),
  I("sandbox", "Sandbox", "kids", 1.5, 1.5, 0.25, () => [B(0, 0, 0.1, 1.5, 1.5, 0.2, "Wood_Teak"), B(0, 0, 0.19, 1.34, 1.34, 0.04, "Sand")], "sandpit playground garden"),
  I("trampoline", "Trampoline", "kids", 3.0, 3.0, 0.9, () => [col(0, 0, 0.8, 1.5, 0.08, "Plastic_Blue"), col(0, 0, 0.84, 1.3, 0.05, "Rubber_Black"), ...[0, 1, 2, 3, 4, 5].map((i) => col(Math.cos(i * 1.047) * 1.4, Math.sin(i * 1.047) * 1.4, 0, 0.03, 0.8, "Metal_Steel"))], "garden play"),
  I("playhouse", "Playhouse", "kids", 1.6, 1.4, 1.9, () => [B(0, 0, 0.7, 1.6, 1.4, 1.4, "Plastic_Yellow"), B(0, 0, 1.5, 1.8, 1.6, 0.2, "Plastic_Red"), B(0, 0, 1.7, 1.2, 1.6, 0.2, "Plastic_Red"), B(0, 0, 1.85, 0.5, 1.6, 0.12, "Plastic_Red"), B(0.3, 0.705, 0.5, 0.5, 0.01, 1.0, "Wood_Oak")], "wendy cubby garden"),
  I("basketball", "Basketball hoop", "kids", 1.1, 1.0, 3.4, () => [B(0, -0.4, 0.1, 0.9, 0.6, 0.2, "Rubber_Black"), col(0, -0.4, 0.2, 0.05, 2.9, "Metal_Dark"), B(0, -0.2, 3.0, 1.1, 0.04, 0.75, "Paper_White"), col(0, 0.05, 2.75, 0.23, 0.02, "Fire_Orange")], "sports drive"),
  // ---- lighting and decor
  F("plant", "decor", "houseplant pot"), I("floor_lamp", "Floor lamp", "decor", 0.4, 0.4, 1.6, () => [col(0, 0, 0, 0.14, 0.03, "Metal_Dark"), col(0, 0, 0.03, 0.012, 1.3, "Metal_Dark"), col(0, 0, 1.3, 0.18, 0.28, "Lamp_Shade")], "light standard"),
  I("arc_lamp", "Arc lamp", "decor", 0.4, 1.5, 1.9, () => [col(0, -0.6, 0, 0.16, 0.06, "Stone_Sill"), col(0, -0.6, 0.06, 0.015, 1.8, "Metal_Steel"), B(0, 0, 1.86, 0.02, 1.2, 0.02, "Metal_Steel"), col(0, 0.6, 1.6, 0.17, 0.2, "Metal_Steel")], "light"),
  I("table_lamp", "Lamp on a small table", "decor", 0.45, 0.45, 1.0, () => [...rtable(0.22, 0.55, "Wood_Walnut"), col(0, 0, 0.55, 0.05, 0.2, "Ceramic_Pot"), col(0, 0, 0.75, 0.13, 0.2, "Lamp_Shade")], "light"),
  I("ceiling_fan", "Ceiling fan", "decor", 1.3, 1.3, 2.4, () => [col(0, 0, 2.2, 0.09, 0.14, "Metal_White"), B(0, 0, 2.2, 1.3, 0.12, 0.015, "Wood_Oak"), B(0, 0, 2.2, 0.12, 1.3, 0.015, "Wood_Oak")], "light"),
  I("pendant", "Pendant light", "decor", 0.45, 0.45, 2.4, () => [col(0, 0, 1.75, 0.22, 0.22, "Copper"), col(0, 0, 1.97, 0.006, 0.43, "Plinth_Dark")], "ceiling lamp"),
  I("chandelier", "Chandelier", "decor", 0.8, 0.8, 2.4, () => [col(0, 0, 1.9, 0.02, 0.5, "Copper"), col(0, 0, 1.75, 0.38, 0.03, "Copper"), ...[0, 1, 2, 3, 4, 5].map((i) => col(Math.cos(i * 1.047) * 0.35, Math.sin(i * 1.047) * 0.35, 1.78, 0.03, 0.12, "Lamp_Shade"))], "ceiling light"),
  I("plant_big", "Large potted plant", "decor", 0.7, 0.7, 1.8, () => potted(0.25, 0.45, 1.35), "fiddle fig indoor tree"),
  I("plant_small", "Small plant", "decor", 0.25, 0.25, 0.4, () => potted(0.09, 0.14, 0.26, "Plant_Leaves", "Ceramic_White"), "succulent pot"),
  I("plant_stand", "Plant on a stand", "decor", 0.35, 0.35, 1.1, () => [...legs(0.3, 0.3, 0.55, 0.025, "Wood_Oak", 0), ...potted(0.13, 0.2, 0.4).map((p) => ({ ...p, c: [p.c[0], p.c[1], p.c[2] + 0.5] }))], "houseplant"),
  I("art_wall", "Framed picture", "decor", 1.0, 0.05, 1.9, () => [B(0, 0, 1.55, 1.0, 0.03, 0.7, "Wood_Walnut"), B(0, 0.016, 1.55, 0.9, 0.004, 0.6, "Paper_White")], "art painting wall"),
  I("aquarium", "Aquarium", "decor", 1.2, 0.45, 1.35, () => [B(0, 0, 0.35, 1.2, 0.45, 0.7, "Wood_Walnut"), B(0, 0, 1.0, 1.2, 0.45, 0.6, "Water"), slab(1.3, 1.2, 0.45, 0.05, "Plinth_Dark")], "fish tank"),
  I("radiator", "Radiator", "decor", 1.0, 0.12, 0.75, () => [B(0, 0, 0.45, 1.0, 0.08, 0.6, "Metal_White")], "heating"),
  I("screen_room", "Room divider", "decor", 1.8, 0.3, 1.75, () => [-0.6, 0, 0.6].map((x, i) => B(x, i % 2 ? 0.08 : -0.08, 0.875, 0.6, 0.03, 1.75, "Wood_Oak")), "partition folding screen"),
  I("pet_bed", "Pet bed", "decor", 0.8, 0.6, 0.18, () => [B(0, 0, 0.07, 0.8, 0.6, 0.14, "Fabric_Charcoal"), B(0, 0, 0.15, 0.6, 0.4, 0.04, "Fabric_Beige")], "dog cat"),
  I("cat_tree", "Cat tree", "decor", 0.6, 0.6, 1.5, () => [slab(0, 0.6, 0.6, 0.05, "Fabric_Beige"), col(-0.15, 0, 0.05, 0.05, 1.3, "Fabric_Rug"), col(0.15, 0.1, 0.05, 0.05, 0.7, "Fabric_Rug"), slab(0.75, 0.4, 0.4, 0.05, "Fabric_Beige", 0.12, 0.1), slab(1.35, 0.45, 0.45, 0.06, "Fabric_Beige", -0.1, 0)], "pet scratch"),
  // ---- fitness and games
  I("treadmill", "Treadmill", "fitness", 0.85, 1.8, 1.4, () => [B(0, 0.1, 0.12, 0.8, 1.6, 0.16, "Paint_Black"), B(-0.38, -0.65, 0.7, 0.05, 0.08, 1.1, "Paint_Grey"), B(0.38, -0.65, 0.7, 0.05, 0.08, 1.1, "Paint_Grey"), B(0, -0.68, 1.3, 0.8, 0.12, 0.25, "Screen_Black")], "gym running"),
  I("exercise_bike", "Exercise bike", "fitness", 0.55, 1.1, 1.3, () => [B(0, 0, 0.05, 0.5, 1.0, 0.06, "Paint_Black"), B(0, 0.25, 0.45, 0.08, 0.5, 0.5, "Paint_Red"), col(0, -0.2, 0.1, 0.03, 0.8, "Paint_Black"), B(0, -0.2, 0.92, 0.22, 0.28, 0.06, "Rubber_Black"), col(0, 0.4, 0.5, 0.03, 0.7, "Paint_Black"), B(0, 0.4, 1.22, 0.45, 0.04, 0.04, "Rubber_Black")], "gym spin cycle"),
  I("weight_bench", "Weight bench + rack", "fitness", 1.5, 1.7, 1.3, () => [B(0, 0.2, 0.43, 0.3, 1.2, 0.08, "Rubber_Black"), ...legs(0.3, 1.2, 0.4, 0.05, "Paint_Grey", 0).map((p) => ({ ...p, c: [p.c[0], p.c[1] + 0.2, p.c[2]] })), B(-0.5, -0.5, 0.6, 0.06, 0.06, 1.2, "Paint_Grey"), B(0.5, -0.5, 0.6, 0.06, 0.06, 1.2, "Paint_Grey"), B(0, -0.5, 1.1, 1.5, 0.03, 0.03, "Metal_Steel"), B(-0.68, -0.5, 1.1, 0.06, 0.4, 0.4, "Rubber_Black"), B(0.68, -0.5, 1.1, 0.06, 0.4, 0.4, "Rubber_Black")], "gym barbell"),
  I("yoga_mat", "Yoga mat", "fitness", 0.65, 1.8, 0.01, () => [B(0, 0, 0.006, 0.65, 1.8, 0.008, "Fabric_Green")], "exercise", { flat: true }),
  I("pool_table", "Pool table", "fitness", 1.5, 2.7, 0.82, () => [B(0, 0, 0.7, 1.5, 2.7, 0.2, "Wood_Walnut"), B(0, 0, 0.805, 1.3, 2.5, 0.01, "Felt_Green"), ...legs(1.5, 2.7, 0.6, 0.14, "Wood_Walnut", 0.08)], "billiards snooker games"),
  I("ping_pong", "Table tennis table", "fitness", 1.53, 2.74, 0.92, () => [slab(0.74, 1.53, 2.74, 0.03, "Paint_Blue"), B(0, 0, 0.84, 1.7, 0.01, 0.15, "Paper_White"), ...legs(1.3, 2.3, 0.74, 0.04, "Metal_Dark", 0)], "ping pong games"),
  I("foosball", "Foosball table", "fitness", 0.75, 1.4, 0.9, () => [B(0, 0, 0.75, 0.75, 1.4, 0.25, "Wood_Oak"), B(0, 0, 0.87, 0.65, 1.2, 0.01, "Felt_Green"), ...legs(0.75, 1.4, 0.63, 0.08, "Wood_Oak", 0), ...[-0.4, 0, 0.4].map((y) => B(0, y, 0.92, 1.1, 0.015, 0.015, "Metal_Steel"))], "table football games"),
  I("hot_tub", "Hot tub", "fitness", 2.1, 2.1, 0.9, () => [B(0, 0, 0.44, 2.1, 2.1, 0.88, "Wood_Teak"), B(0, 0, 0.86, 1.8, 1.8, 0.05, "Water"), B(1.25, 0, 0.2, 0.4, 0.8, 0.4, "Wood_Teak")], "spa jacuzzi garden"),
  I("sauna", "Sauna cabin", "fitness", 2.0, 1.8, 2.1, () => [B(0, 0, 1.05, 2.0, 1.8, 2.1, "Wood_Oak"), B(-0.3, 0.905, 1.0, 0.7, 0.01, 1.9, "Glass"), slab(2.1, 2.1, 1.9, 0.06, "Wood_Walnut")], "spa garden"),
  // ---- trees, shrubs and plants (the first six use the garden's own leafy models)
  I("g_tree_small", "Small tree", "plants", 2.2, 2.2, 3.0, () => roundTree(3, 1.1), "garden sapling", { garden: ["tree", 3] }),
  I("g_tree", "Tree", "plants", 3.2, 3.2, 4.5, () => roundTree(4.5, 1.6), "garden", { garden: ["tree", 4.5] }),
  I("g_tree_tall", "Tall tree", "plants", 4.6, 4.6, 7.5, () => roundTree(7.5, 2.3), "garden large mature oak", { garden: ["tree", 7.5] }),
  I("g_shrub", "Shrub", "plants", 0.9, 0.9, 0.8, () => [col(0, 0, 0, 0.42, 0.45, "Plant_Leaves"), col(0, 0, 0.45, 0.3, 0.3, "Plant_Leaves")], "garden bush", { garden: ["shrub", 0.9] }),
  I("g_shrub_big", "Large shrub", "plants", 1.5, 1.5, 1.3, () => [col(0, 0, 0, 0.7, 0.75, "Leaf_Dark"), col(0, 0, 0.75, 0.5, 0.5, "Leaf_Dark")], "garden bush", { garden: ["shrub", 1.5] }),
  I("g_bed", "Flower bed", "plants", 2.0, 1.0, 0.35, () => [B(0, 0, 0.06, 2.0, 1.0, 0.12, "Soil"), ...flowers(1.8, 0.8, 0.12)], "garden border flowers", { garden: ["bed", 2] }),
  I("conifer", "Conifer", "plants", 2.2, 2.2, 5.0, () => conifer(5, 1.1), "pine fir spruce evergreen tree"),
  I("conifer_small", "Small conifer", "plants", 1.2, 1.2, 2.2, () => conifer(2.2, 0.6), "pine fir evergreen tree"),
  I("cypress", "Cypress", "plants", 0.9, 0.9, 4.5, () => [col(0, 0, 0, 0.08, 0.5, "Trunk_Brown"), col(0, 0, 0.4, 0.42, 2.6, "Leaf_Dark"), col(0, 0, 3.0, 0.3, 1.0, "Leaf_Dark"), col(0, 0, 4.0, 0.15, 0.5, "Leaf_Dark")], "italian column tree"),
  I("palm", "Palm tree", "plants", 3.0, 3.0, 5.5, () => palm(5.5), "tropical"), I("palm_small", "Small palm", "plants", 3.0, 3.0, 3.0, () => palm(3.0), "tropical"),
  I("birch", "Birch", "plants", 2.4, 2.4, 6.0, () => [col(0, 0, 0, 0.09, 3.2, "Paper_White"), col(0, 0, 2.6, 0.9, 1.0, "Plant_Leaves"), col(0, 0, 3.6, 1.2, 1.3, "Plant_Leaves"), col(0, 0, 4.9, 0.8, 1.1, "Plant_Leaves")], "tree silver"),
  I("fruit_tree", "Fruit tree", "plants", 2.6, 2.6, 3.2, () => [...roundTree(3.2, 1.3), ...[0, 1, 2, 3, 4, 5].map((i) => col(Math.cos(i * 1.05) * 1.1, Math.sin(i * 1.05) * 1.1, 1.8 + (i % 3) * 0.3, 0.07, 0.12, "Paint_Red"))], "apple orchard"),
  I("hedge", "Hedge, 2 m", "plants", 2.0, 0.6, 1.2, () => [B(0, 0, 0.62, 2.0, 0.6, 1.16, "Leaf_Dark"), B(0, 0, 0.02, 1.8, 0.3, 0.04, "Soil")], "privet box border"),
  I("hedge_tall", "Tall hedge, 3 m", "plants", 3.0, 0.8, 2.0, () => [B(0, 0, 1.02, 3.0, 0.8, 1.96, "Leaf_Dark")], "privacy screen"),
  I("topiary", "Topiary ball", "plants", 0.7, 0.7, 1.3, () => [col(0, 0, 0, 0.22, 0.35, "Ceramic_Pot"), col(0, 0, 0.35, 0.03, 0.3, "Trunk_Brown"), col(0, 0, 0.62, 0.25, 0.14, "Leaf_Dark"), col(0, 0, 0.76, 0.34, 0.36, "Leaf_Dark"), col(0, 0, 1.12, 0.25, 0.14, "Leaf_Dark")], "box clipped"),
  I("bamboo", "Bamboo screen", "plants", 1.6, 0.4, 2.6, () => [B(0, 0, 0.15, 1.6, 0.4, 0.3, "Stone_Grey"), ...Array.from({ length: 9 }, (_, i) => col(-0.7 + i * 0.175, (i % 2 - 0.5) * 0.12, 0.3, 0.025, 1.9 + (i % 3) * 0.15, "Plastic_Green")), B(0, 0, 2.0, 1.5, 0.36, 0.7, "Plant_Leaves")], "privacy"),
  I("cactus", "Cactus", "plants", 0.9, 0.4, 1.8, () => [col(0, 0, 0, 0.16, 1.8, "Plastic_Green"), B(-0.3, 0, 0.9, 0.3, 0.14, 0.14, "Plastic_Green"), col(-0.4, 0, 0.9, 0.08, 0.6, "Plastic_Green"), B(0.28, 0, 1.2, 0.28, 0.14, 0.14, "Plastic_Green"), col(0.38, 0, 1.2, 0.08, 0.4, "Plastic_Green")], "desert saguaro"),
  I("grass_clump", "Ornamental grass", "plants", 0.8, 0.8, 0.9, () => [col(0, 0, 0, 0.2, 0.5, "Plant_Leaves"), col(0, 0, 0.3, 0.38, 0.35, "Plant_Leaves"), col(0, 0, 0.6, 0.28, 0.3, "Sand")], "pampas"),
  I("planter_box", "Planter box", "plants", 1.2, 0.4, 0.75, () => [B(0, 0, 0.2, 1.2, 0.4, 0.4, "Wood_Teak"), B(0, 0, 0.4, 1.1, 0.32, 0.03, "Soil"), ...flowers(1.0, 0.3, 0.42, ["Flower_Purple", "Flower_White", "Plant_Leaves"])], "flowers trough"),
  I("planter_tall", "Tall planter", "plants", 0.45, 0.45, 1.5, () => [B(0, 0, 0.4, 0.45, 0.45, 0.8, "Stone_Grey"), col(0, 0, 0.8, 0.26, 0.4, "Plant_Leaves"), col(0, 0, 1.2, 0.18, 0.3, "Plant_Leaves")], "pot"),
  I("raised_bed", "Raised vegetable bed", "plants", 2.4, 1.2, 0.6, () => [B(0, 0, 0.2, 2.4, 1.2, 0.4, "Wood_Teak"), B(0, 0, 0.4, 2.28, 1.08, 0.03, "Soil"), ...[-0.35, 0, 0.35].flatMap((y) => [-0.9, -0.45, 0, 0.45, 0.9].map((x) => col(x, y, 0.42, 0.12, 0.18, "Plant_Leaves")))], "veg garden kitchen"),
  I("flower_pots", "Flower pots", "plants", 1.0, 0.45, 0.6, () => [[-0.32, 0.16, "Flower_Pink"], [0.05, 0.2, "Flower_Yellow"], [0.36, 0.13, "Flower_Purple"]].flatMap(([x, r, m]) => [col(x, 0, 0, r, r * 1.6, "Ceramic_Pot"), col(x, 0, r * 1.6, r * 1.2, 0.18, m)]), "patio"),
  I("rose_bush", "Rose bush", "plants", 0.9, 0.9, 1.0, () => [col(0, 0, 0, 0.4, 0.6, "Leaf_Dark"), col(0, 0, 0.6, 0.3, 0.25, "Leaf_Dark"), ...[0, 1, 2, 3, 4].map((i) => col(Math.cos(i * 1.26) * 0.3, Math.sin(i * 1.26) * 0.3, 0.55 + (i % 2) * 0.2, 0.07, 0.08, "Paint_Red"))], "flowers shrub"),
  I("lavender", "Lavender row", "plants", 1.8, 0.5, 0.55, () => Array.from({ length: 5 }, (_, i) => [col(-0.72 + i * 0.36, 0, 0, 0.2, 0.3, "Plant_Leaves"), col(-0.72 + i * 0.36, 0, 0.3, 0.16, 0.22, "Flower_Purple")]).flat(), "border flowers"),
  // ---- outdoor living
  F("outdoor_set", "outdoor", "patio table"), I("patio_sofa", "Patio sofa", "outdoor", 2.0, 0.85, 0.75, () => sofa(2.0, 0.85, 3, "Wood_Teak", "Fabric_Beige"), "rattan garden couch"),
  I("patio_set", "Patio lounge set", "outdoor", 2.6, 2.4, 0.75, () => [...sofa(2.0, 0.85, 3, "Wood_Teak", "Fabric_Beige").map((p) => ({ ...p, c: [p.c[0], p.c[1] - 0.75, p.c[2]] })), ...table(1.0, 0.6, 0.38, "Wood_Teak").map((p) => ({ ...p, c: [p.c[0], p.c[1] + 0.2, p.c[2]] })), B(-1.0, 0.75, 0.2, 0.75, 0.75, 0.4, "Wood_Teak"), B(-1.0, 0.75, 0.45, 0.65, 0.65, 0.12, "Fabric_Beige"), B(1.0, 0.75, 0.2, 0.75, 0.75, 0.4, "Wood_Teak"), B(1.0, 0.75, 0.45, 0.65, 0.65, 0.12, "Fabric_Beige")], "garden rattan conversation"),
  I("lounger", "Sun lounger", "outdoor", 0.7, 2.0, 0.75, () => [B(0, 0.25, 0.3, 0.7, 1.5, 0.08, "Wood_Teak"), B(0, -0.68, 0.5, 0.7, 0.55, 0.08, "Wood_Teak"), ...legs(0.7, 1.9, 0.26, 0.05, "Wood_Teak"), B(0, 0.25, 0.36, 0.62, 1.4, 0.05, "Paper_White")], "sunbed deck chair pool"),
  I("umbrella", "Patio umbrella", "outdoor", 2.7, 2.7, 2.5, () => [col(0, 0, 0, 0.25, 0.1, "Stone_Grey"), col(0, 0, 0.1, 0.025, 2.3, "Wood_Teak"), col(0, 0, 2.1, 1.35, 0.06, "Canvas_Blue"), col(0, 0, 2.16, 0.9, 0.14, "Canvas_Blue"), col(0, 0, 2.3, 0.4, 0.14, "Canvas_Blue")], "parasol shade"),
  I("bbq", "Barbecue grill", "outdoor", 1.4, 0.6, 1.15, () => [B(0, 0, 0.45, 0.7, 0.55, 0.9, "Paint_Black"), B(0, 0, 1.0, 0.72, 0.5, 0.24, "Metal_Steel"), slab(0.85, 0.35, 0.5, 0.03, "Metal_Steel", -0.52, 0), slab(0.85, 0.35, 0.5, 0.03, "Metal_Steel", 0.52, 0)], "bbq gas"),
  I("kettle_grill", "Kettle grill", "outdoor", 0.6, 0.6, 1.0, () => [col(0, 0, 0.6, 0.28, 0.2, "Paint_Black"), col(0, 0, 0.8, 0.2, 0.14, "Paint_Black"), ...[0, 1, 2].map((i) => col(Math.cos(i * 2.09) * 0.2, Math.sin(i * 2.09) * 0.2, 0, 0.015, 0.6, "Metal_Steel"))], "bbq charcoal"),
  I("outdoor_kitchen", "Outdoor kitchen", "outdoor", 2.6, 0.75, 1.15, () => [B(0, 0, 0.44, 2.6, 0.7, 0.88, "Stone_Grey"), slab(0.88, 2.7, 0.78, 0.05, "Worktop_Stone"), B(-0.6, 0, 1.03, 0.8, 0.55, 0.22, "Metal_Steel"), B(0.8, 0.02, 0.94, 0.45, 0.35, 0.01, "Metal_Steel")], "bbq grill bar"),
  I("pizza_oven", "Pizza oven", "outdoor", 1.0, 1.0, 1.9, () => [B(0, 0, 0.45, 1.0, 1.0, 0.9, "Brick_Red"), col(0, 0, 0.9, 0.48, 0.35, "Wall_Render"), col(0, 0, 1.25, 0.32, 0.18, "Wall_Render"), col(0, -0.2, 1.4, 0.07, 0.5, "Paint_Black"), B(0, 0.46, 1.05, 0.4, 0.06, 0.24, "Plinth_Dark")], "wood fired"),
  I("fire_pit", "Fire pit", "outdoor", 1.0, 1.0, 0.45, () => [col(0, 0, 0, 0.5, 0.35, "Stone_Grey"), col(0, 0, 0.3, 0.38, 0.08, "Plinth_Dark"), col(0, 0, 0.38, 0.2, 0.1, "Fire_Orange")], "bowl"),
  I("fire_pit_seats", "Fire pit with 4 chairs", "outdoor", 3.4, 3.4, 0.95, () => [col(0, 0, 0, 0.5, 0.35, "Stone_Grey"), col(0, 0, 0.35, 0.2, 0.1, "Fire_Orange"), ...[[0, -1.35, [0, 1]], [0, 1.35, [0, -1]], [-1.35, 0, [1, 0]], [1.35, 0, [-1, 0]]].flatMap(([x, y, d]) => chair(x, y, d, "Wood_Teak", 0.36, 0.6))], "adirondack"),
  I("adirondack", "Adirondack chair", "outdoor", 0.75, 0.9, 0.95, () => chair(0, 0, [0, 1], "Wood_Teak", 0.36, 0.62), "garden seat"),
  I("garden_bench", "Garden bench", "outdoor", 1.5, 0.6, 0.9, () => [slab(0.42, 1.5, 0.5, 0.05, "Wood_Teak"), B(0, -0.24, 0.7, 1.5, 0.05, 0.4, "Wood_Teak"), ...legs(1.5, 0.5, 0.42, 0.07, "Wood_Teak"), B(-0.72, 0, 0.6, 0.06, 0.5, 0.05, "Wood_Teak"), B(0.72, 0, 0.6, 0.06, 0.5, 0.05, "Wood_Teak")], "seat park"),
  I("picnic_table", "Picnic table", "outdoor", 1.8, 1.6, 0.75, () => [slab(0.7, 1.8, 0.75, 0.05, "Wood_Teak"), slab(0.42, 1.8, 0.28, 0.05, "Wood_Teak", 0, -0.65), slab(0.42, 1.8, 0.28, 0.05, "Wood_Teak", 0, 0.65), B(-0.7, 0, 0.35, 0.08, 1.5, 0.08, "Wood_Teak"), B(0.7, 0, 0.35, 0.08, 1.5, 0.08, "Wood_Teak"), B(-0.7, 0, 0.2, 0.08, 0.08, 0.7, "Wood_Teak"), B(0.7, 0, 0.2, 0.08, 0.08, 0.7, "Wood_Teak")], "bench park"),
  I("hammock", "Hammock on a stand", "outdoor", 1.0, 3.2, 1.1, () => [B(0, 0, 0.04, 0.08, 3.0, 0.08, "Wood_Teak"), B(0, -1.5, 0.04, 1.0, 0.08, 0.08, "Wood_Teak"), B(0, 1.5, 0.04, 1.0, 0.08, 0.08, "Wood_Teak"), B(0, -1.45, 0.55, 0.07, 0.07, 1.1, "Wood_Teak"), B(0, 1.45, 0.55, 0.07, 0.07, 1.1, "Wood_Teak"), B(0, 0, 0.5, 0.9, 2.2, 0.04, "Fabric_Terracotta")], "garden"),
  I("swing_seat", "Porch swing", "outdoor", 1.8, 0.9, 2.0, () => [B(-0.85, 0, 1.0, 0.08, 0.9, 2.0, "Wood_White"), B(0.85, 0, 1.0, 0.08, 0.9, 2.0, "Wood_White"), B(0, 0, 1.96, 1.8, 0.9, 0.08, "Wood_White"), B(0, 0.05, 0.5, 1.4, 0.5, 0.06, "Wood_White"), B(0, -0.2, 0.8, 1.4, 0.05, 0.5, "Wood_White"), B(0, 0.05, 0.56, 1.3, 0.45, 0.06, "Fabric_Navy")], "garden seat"),
  I("pool", "Swimming pool, 8 x 4 m", "outdoor", 4.8, 8.8, 0.1, () => [B(0, 0, 0.03, 4.8, 8.8, 0.06, "Stone_Sill"), B(0, 0, 0.065, 4.0, 8.0, 0.02, "Water"), B(1.7, -3.6, 0.5, 0.04, 0.5, 0.9, "Metal_Steel"), B(1.4, -3.6, 0.5, 0.04, 0.5, 0.9, "Metal_Steel")], "swim water", { flat: true }),
  I("pool_small", "Plunge pool, 4 x 2.5 m", "outdoor", 3.1, 4.6, 0.1, () => [B(0, 0, 0.03, 3.1, 4.6, 0.06, "Stone_Sill"), B(0, 0, 0.065, 2.5, 4.0, 0.02, "Water")], "swim water", { flat: true }),
  I("pool_round", "Above-ground pool", "outdoor", 3.7, 3.7, 1.2, () => [col(0, 0, 0, 1.85, 1.15, "Plastic_Blue"), col(0, 0, 1.12, 1.75, 0.06, "Water"), B(1.95, 0, 0.6, 0.4, 0.5, 1.2, "Paper_White")], "swim water"),
  I("pond", "Garden pond", "outdoor", 2.6, 2.6, 0.12, () => [col(0, 0, 0, 1.3, 0.08, "Stone_Grey"), col(0, 0, 0.07, 1.1, 0.03, "Water"), col(0.5, 0.3, 0.1, 0.18, 0.02, "Plant_Leaves"), col(-0.3, -0.4, 0.1, 0.14, 0.02, "Plant_Leaves")], "water koi lily", { flat: true }),
  I("fountain", "Fountain", "outdoor", 1.8, 1.8, 1.4, () => [col(0, 0, 0, 0.9, 0.35, "Stone_Grey"), col(0, 0, 0.3, 0.8, 0.04, "Water"), col(0, 0, 0.3, 0.12, 0.6, "Stone_Grey"), col(0, 0, 0.9, 0.4, 0.1, "Stone_Grey"), col(0, 0, 1.0, 0.07, 0.4, "Stone_Grey")], "water feature"),
  I("bird_bath", "Bird bath", "outdoor", 0.6, 0.6, 0.8, () => [col(0, 0, 0, 0.18, 0.05, "Stone_Grey"), col(0, 0, 0.05, 0.07, 0.65, "Stone_Grey"), col(0, 0, 0.7, 0.3, 0.08, "Stone_Grey"), col(0, 0, 0.77, 0.25, 0.02, "Water")], "garden"),
  I("statue", "Garden statue", "outdoor", 0.6, 0.6, 1.9, () => [B(0, 0, 0.3, 0.6, 0.6, 0.6, "Stone_Grey"), col(0, 0, 0.6, 0.16, 0.9, "Stone_Sill"), col(0, 0, 1.5, 0.12, 0.25, "Stone_Sill")], "sculpture plinth"),
  I("patio_heater", "Patio heater", "outdoor", 0.8, 0.8, 2.2, () => [col(0, 0, 0, 0.23, 0.7, "Metal_Steel"), col(0, 0, 0.7, 0.03, 1.2, "Metal_Steel"), col(0, 0, 1.9, 0.1, 0.2, "Fire_Orange"), col(0, 0, 2.1, 0.4, 0.05, "Metal_Steel")], "gas"),
  I("string_lights", "String light poles", "outdoor", 4.0, 0.2, 2.6, () => [col(-1.95, 0, 0, 0.03, 2.6, "Paint_Black"), col(1.95, 0, 0, 0.03, 2.6, "Paint_Black"), B(0, 0, 2.5, 3.9, 0.01, 0.01, "Plinth_Dark"), ...Array.from({ length: 9 }, (_, i) => col(-1.6 + i * 0.4, 0, 2.38, 0.035, 0.1, "Lamp_Shade"))], "festoon party"),
  // ---- garden and yard
  I("compost", "Compost bin", "garden", 0.9, 0.9, 0.9, () => [B(0, 0, 0.42, 0.9, 0.9, 0.84, "Plastic_Green"), slab(0.84, 0.95, 0.95, 0.05, "Paint_Black")], "garden waste"),
  I("water_butt", "Rain barrel", "garden", 0.6, 0.6, 1.0, () => [col(0, 0, 0.1, 0.28, 0.9, "Plastic_Green"), col(0, 0, 0, 0.3, 0.1, "Plinth_Dark")], "water butt"),
  I("wheelbarrow", "Wheelbarrow", "garden", 0.65, 1.4, 0.65, () => [B(0, -0.1, 0.45, 0.6, 0.8, 0.3, "Paint_Green"), B(0, 0.5, 0.2, 0.08, 0.4, 0.4, "Rubber_Black"), B(-0.25, -0.6, 0.45, 0.03, 0.5, 0.03, "Wood_Oak"), B(0.25, -0.6, 0.45, 0.03, 0.5, 0.03, "Wood_Oak")], "tools"),
  I("mower", "Lawn mower", "garden", 0.55, 1.5, 1.0, () => [B(0, 0.3, 0.2, 0.55, 0.8, 0.25, "Paint_Red"), B(0, 0.3, 0.4, 0.3, 0.3, 0.2, "Paint_Black"), B(-0.2, -0.4, 0.6, 0.02, 0.9, 0.02, "Metal_Steel"), B(0.2, -0.4, 0.6, 0.02, 0.9, 0.02, "Metal_Steel"), B(0, -0.85, 0.98, 0.45, 0.03, 0.03, "Rubber_Black")], "grass"),
  I("clothesline", "Rotary clothes line", "garden", 2.6, 2.6, 1.9, () => [col(0, 0, 0, 0.025, 1.85, "Metal_Steel"), B(0, 0, 1.85, 2.6, 0.02, 0.02, "Metal_Steel"), B(0, 0, 1.85, 0.02, 2.6, 0.02, "Metal_Steel"), B(0.6, 0, 1.5, 0.6, 0.01, 0.6, "Paper_White")], "washing dryer"),
  I("dog_house", "Dog house", "garden", 0.9, 1.1, 0.95, () => [B(0, 0, 0.35, 0.9, 1.1, 0.7, "Wood_Teak"), B(0, 0, 0.76, 1.0, 1.2, 0.12, "Paint_Red"), B(0, 0, 0.87, 0.55, 1.2, 0.1, "Paint_Red"), B(0, 0.555, 0.3, 0.4, 0.01, 0.5, "Plinth_Dark")], "kennel pet"),
  I("chicken_coop", "Chicken coop", "garden", 2.4, 1.2, 1.5, () => [B(-0.6, 0, 0.8, 1.2, 1.2, 0.9, "Wood_Teak"), ...legs(1.2, 1.2, 0.35, 0.06, "Wood_Teak", 0).map((p) => ({ ...p, c: [p.c[0] - 0.6, p.c[1], p.c[2]] })), B(-0.6, 0, 1.32, 1.35, 1.35, 0.12, "Paint_Green"), ...legs(1.2, 1.2, 1.0, 0.04, "Wood_Teak", 0).map((p) => ({ ...p, c: [p.c[0] + 0.6, p.c[1], p.c[2]] })), slab(1.0, 1.2, 1.2, 0.03, "Metal_Corrugated", 0.6, 0)], "hens run"),
  I("beehive", "Beehive", "garden", 0.5, 0.55, 0.9, () => [...legs(0.5, 0.55, 0.25, 0.05, "Wood_Oak", 0), B(0, 0, 0.5, 0.5, 0.55, 0.5, "Paper_White"), slab(0.75, 0.58, 0.63, 0.08, "Metal_Corrugated")], "bees"),
  I("log_store", "Log store", "garden", 1.8, 0.6, 1.4, () => [...legs(1.8, 0.6, 1.3, 0.07, "Wood_Teak", 0), slab(0.1, 1.8, 0.6, 0.04, "Wood_Teak"), B(0, 0, 0.6, 1.6, 0.5, 0.9, "Trunk_Brown"), slab(1.3, 2.0, 0.8, 0.05, "Wood_Teak")], "firewood"),
  I("stepping", "Stepping stones", "garden", 0.6, 3.0, 0.04, () => [0, 1, 2, 3, 4].map((i) => col((i % 2 - 0.5) * 0.16, -1.2 + i * 0.6, 0, 0.24, 0.04, "Stone_Grey")), "path", { flat: true }),
  I("gravel_patch", "Gravel area, 3 x 3 m", "garden", 3.0, 3.0, 0.03, () => [B(0, 0, 0.015, 3.0, 3.0, 0.03, "Gravel")], "path stone", { flat: true }),
  I("paving_patch", "Paved patio, 4 x 3 m", "garden", 4.0, 3.0, 0.04, () => [B(0, 0, 0.02, 4.0, 3.0, 0.04, "Paving")], "terrace slabs", { flat: true }),
  I("deck_patch", "Timber deck, 4 x 3 m", "garden", 4.0, 3.0, 0.15, () => [B(0, 0, 0.075, 4.0, 3.0, 0.15, "Deck_Timber")], "decking terrace", { flat: true }),
  I("boulder", "Boulders", "garden", 1.6, 1.0, 0.7, () => [col(-0.3, 0, 0, 0.45, 0.6, "Stone_Grey"), col(0.4, 0.1, 0, 0.32, 0.4, "Stone_Grey"), col(0.1, -0.3, 0, 0.2, 0.25, "Stone_Grey")], "rock stone"),
  I("garden_light", "Path light", "garden", 0.15, 0.15, 0.6, () => [col(0, 0, 0, 0.03, 0.5, "Paint_Black"), col(0, 0, 0.5, 0.06, 0.1, "Lamp_Shade")], "bollard lamp"),
  I("flagpole", "Flagpole", "garden", 1.3, 0.2, 6.0, () => [col(0, 0, 0, 0.04, 6.0, "Metal_Steel"), B(0.6, 0, 5.4, 1.1, 0.01, 0.7, "Paint_Blue")], "flag"),
  // ---- driveway and street
  I("car", "Car", "drive", 1.8, 4.5, 1.45, () => car(1.8, 4.5, 1.45, "Paint_Grey"), "sedan saloon vehicle"),
  I("car_red", "Hatchback", "drive", 1.75, 4.0, 1.5, () => car(1.75, 4.0, 1.5, "Paint_Red", 0.62), "car vehicle small"),
  I("suv", "SUV", "drive", 1.95, 4.8, 1.75, () => car(1.95, 4.8, 1.75, "Paint_Black", 0.66), "car 4x4 vehicle"),
  I("pickup", "Pickup truck", "drive", 2.0, 5.6, 1.85, () => car(2.0, 5.6, 1.85, "Paint_Blue", 0.42, 1), "truck vehicle ute"),
  I("van", "Van", "drive", 2.0, 5.2, 2.2, () => [B(0, 0, 1.15, 2.0, 5.2, 1.9, "Paint_White"), B(0, 2.3, 1.55, 1.8, 0.62, 0.6, "Glass_Dark"), ...CORNERS.map(([a, b]) => B(a * 0.9, b * 1.7, 0.35, 0.24, 0.7, 0.7, "Rubber_Black"))], "delivery vehicle"),
  I("motorbike", "Motorbike", "drive", 0.8, 2.1, 1.2, () => [B(0, -0.75, 0.32, 0.14, 0.64, 0.64, "Rubber_Black"), B(0, 0.75, 0.32, 0.14, 0.64, 0.64, "Rubber_Black"), B(0, 0, 0.6, 0.3, 1.0, 0.4, "Paint_Red"), B(0, -0.3, 0.85, 0.28, 0.6, 0.1, "Rubber_Black"), B(0, 0.6, 1.05, 0.7, 0.04, 0.04, "Metal_Steel")], "motorcycle vehicle"),
  I("bicycle", "Bicycle", "drive", 0.55, 1.75, 1.05, () => [B(0, -0.55, 0.34, 0.04, 0.68, 0.68, "Rubber_Black"), B(0, 0.55, 0.34, 0.04, 0.68, 0.68, "Rubber_Black"), B(0, 0, 0.6, 0.04, 1.0, 0.05, "Paint_Blue"), B(0, -0.2, 0.75, 0.04, 0.04, 0.35, "Paint_Blue"), B(0, -0.22, 0.94, 0.14, 0.26, 0.05, "Rubber_Black"), B(0, 0.5, 1.0, 0.55, 0.03, 0.03, "Metal_Steel")], "bike cycle"),
  I("bike_rack", "Bike rack", "drive", 2.0, 0.6, 0.85, () => [B(0, 0, 0.03, 2.0, 0.06, 0.06, "Metal_Steel"), ...[-0.8, -0.4, 0, 0.4, 0.8].flatMap((x) => [B(x, -0.25, 0.42, 0.04, 0.04, 0.8, "Metal_Steel"), B(x, 0.25, 0.42, 0.04, 0.04, 0.8, "Metal_Steel"), B(x, 0, 0.82, 0.04, 0.54, 0.04, "Metal_Steel")])], "cycle stand"),
  I("boat_trailer", "Boat on a trailer", "drive", 2.2, 6.0, 1.9, () => [B(0, 0, 0.45, 1.6, 5.0, 0.12, "Metal_Steel"), B(-0.95, -0.6, 0.32, 0.22, 0.64, 0.64, "Rubber_Black"), B(0.95, -0.6, 0.32, 0.22, 0.64, 0.64, "Rubber_Black"), B(0, -0.3, 1.0, 2.0, 4.6, 1.0, "Paint_White"), B(0, 2.3, 0.95, 1.2, 0.9, 0.8, "Paint_White"), B(0, 0.6, 1.7, 1.4, 0.05, 0.45, "Glass_Dark")], "vehicle"),
  I("camper", "Camper trailer", "drive", 2.3, 5.5, 2.6, () => [B(0, -0.3, 1.45, 2.3, 4.6, 2.1, "Paint_White"), B(-1.05, -0.5, 0.35, 0.24, 0.7, 0.7, "Rubber_Black"), B(1.05, -0.5, 0.35, 0.24, 0.7, 0.7, "Rubber_Black"), B(0, 2.4, 0.6, 0.1, 1.0, 0.1, "Metal_Steel"), B(1.16, 0, 1.7, 0.01, 1.2, 0.6, "Glass_Dark"), B(0, -0.3, 1.2, 2.31, 4.61, 0.12, "Paint_Blue")], "caravan rv vehicle"),
  I("ev_charger", "EV charger", "drive", 0.35, 0.2, 1.5, () => [B(0, 0, 0.6, 0.12, 0.1, 1.2, "Paint_Grey"), B(0, 0.02, 1.3, 0.35, 0.16, 0.45, "Paper_White"), B(0, 0.105, 1.35, 0.2, 0.005, 0.12, "Screen_Black")], "electric car"),
  I("wheelie_bins", "Wheelie bins", "drive", 1.9, 0.75, 1.1, () => [[-0.63, "Plastic_Green"], [0, "Paint_Black"], [0.63, "Plastic_Blue"]].flatMap(([x, m]) => [B(x, 0, 0.5, 0.58, 0.72, 0.95, m), slab(0.97, 0.6, 0.76, 0.06, m, x, 0)]), "trash recycling rubbish garbage"),
  I("mailbox", "Mailbox", "drive", 0.25, 0.5, 1.25, () => [B(0, 0, 0.5, 0.1, 0.1, 1.0, "Wood_Teak"), B(0, 0, 1.12, 0.22, 0.48, 0.24, "Paint_Black"), B(0.115, 0.1, 1.2, 0.01, 0.12, 0.08, "Paint_Red")], "post letterbox"),
  I("street_lamp", "Street lamp", "drive", 0.4, 1.2, 5.0, () => [col(0, -0.5, 0, 0.07, 5.0, "Paint_Black"), B(0, 0, 4.95, 0.08, 1.1, 0.08, "Paint_Black"), B(0, 0.45, 4.88, 0.25, 0.5, 0.08, "Lamp_Shade")], "light post"),
  I("lamp_post", "Garden lamp post", "drive", 0.35, 0.35, 2.6, () => [col(0, 0, 0, 0.09, 0.3, "Paint_Black"), col(0, 0, 0.3, 0.04, 1.9, "Paint_Black"), B(0, 0, 2.38, 0.28, 0.28, 0.36, "Lamp_Shade"), slab(2.56, 0.34, 0.34, 0.04, "Paint_Black")], "light lantern"),
  I("bollard", "Bollard", "drive", 0.2, 0.2, 1.0, () => [col(0, 0, 0, 0.08, 1.0, "Metal_Steel")], "post street"),
  I("street_bench", "Street bench", "drive", 1.8, 0.6, 0.85, () => [slab(0.42, 1.8, 0.5, 0.05, "Wood_Teak"), B(0, -0.24, 0.68, 1.8, 0.05, 0.34, "Wood_Teak"), B(-0.75, 0, 0.21, 0.08, 0.5, 0.42, "Paint_Black"), B(0.75, 0, 0.21, 0.08, 0.5, 0.42, "Paint_Black")], "seat park"),
  I("street_bin", "Litter bin", "drive", 0.5, 0.5, 1.0, () => [col(0, 0, 0, 0.24, 0.9, "Paint_Black"), col(0, 0, 0.9, 0.26, 0.08, "Paint_Black")], "trash rubbish"),
  I("hydrant", "Fire hydrant", "drive", 0.35, 0.35, 0.75, () => [col(0, 0, 0, 0.11, 0.6, "Paint_Red"), col(0, 0, 0.6, 0.08, 0.12, "Paint_Red"), B(0, 0, 0.42, 0.34, 0.1, 0.1, "Paint_Red")], "street"),
  I("bus_shelter", "Bus shelter", "drive", 3.6, 1.5, 2.5, () => [...legs(3.6, 1.5, 2.4, 0.08, "Paint_Black", 0), slab(2.4, 3.8, 1.7, 0.08, "Paint_Grey"), B(0, -0.7, 1.3, 3.4, 0.02, 2.0, "Glass"), slab(0.42, 2.2, 0.4, 0.05, "Metal_Steel", 0, -0.4)], "stop street"),
  I("road_sign", "Street sign", "drive", 0.6, 0.1, 2.6, () => [col(0, 0, 0, 0.03, 2.6, "Metal_Steel"), B(0, 0.03, 2.3, 0.6, 0.02, 0.6, "Paint_Yellow")], "post"),
  I("parking_lines", "Parking bay", "drive", 2.5, 5.0, 0.02, () => [B(-1.22, 0, 0.01, 0.1, 5.0, 0.012, "Paper_White"), B(1.22, 0, 0.01, 0.1, 5.0, 0.012, "Paper_White"), B(0, -2.45, 0.01, 2.5, 0.1, 0.012, "Paper_White")], "car space", { flat: true }),
  // ---- sheds, fences and walls
  I("shed", "Garden shed", "structure", 2.4, 1.8, 2.3, () => [B(0, 0, 1.0, 2.4, 1.8, 2.0, "Wood_Teak"), B(0, 0, 2.08, 2.7, 2.1, 0.16, "Roof_Membrane"), B(0, 0, 2.22, 1.6, 2.1, 0.12, "Roof_Membrane"), B(-0.4, 0.905, 0.95, 0.85, 0.01, 1.85, "Deck_Fascia"), B(0.7, 0.905, 1.4, 0.6, 0.01, 0.5, "Glass")], "storage hut"),
  I("shed_big", "Workshop shed", "structure", 4.0, 3.0, 2.7, () => [B(0, 0, 1.15, 4.0, 3.0, 2.3, "Wall_Render"), B(0, 0, 2.4, 4.4, 3.4, 0.2, "Roof_Membrane"), B(0, 0, 2.58, 2.8, 3.4, 0.16, "Roof_Membrane"), B(-0.9, 1.505, 1.0, 1.6, 0.01, 2.0, "Door_Front"), B(1.2, 1.505, 1.45, 0.9, 0.01, 0.7, "Glass")], "studio garden room"),
  I("greenhouse", "Greenhouse", "structure", 2.5, 3.2, 2.4, () => [B(0, 0, 0.2, 2.5, 3.2, 0.4, "Brick_Red"), B(0, 0, 1.2, 2.44, 3.14, 1.6, "Glass"), B(0, 0, 2.1, 2.6, 3.3, 0.06, "Glass"), B(0, 0, 2.3, 1.3, 3.3, 0.06, "Glass"), ...legs(2.5, 3.2, 2.0, 0.05, "Frame_White", 0), B(0, 0, 1.0, 1.9, 2.6, 0.5, "Plant_Leaves")], "glasshouse garden"),
  I("pergola", "Pergola", "structure", 3.6, 3.0, 2.6, () => [...legs(3.6, 3.0, 2.4, 0.14, "Wood_Teak", 0), B(0, -1.43, 2.47, 3.9, 0.08, 0.16, "Wood_Teak"), B(0, 1.43, 2.47, 3.9, 0.08, 0.16, "Wood_Teak"), ...Array.from({ length: 8 }, (_, i) => B(-1.6 + i * 0.457, 0, 2.6, 0.06, 3.3, 0.12, "Wood_Teak"))], "garden shade arbor"),
  I("gazebo", "Gazebo", "structure", 3.4, 3.4, 3.1, () => [slab(0, 3.4, 3.4, 0.12, "Deck_Timber"), ...legs(3.2, 3.2, 2.3, 0.12, "Wood_White", 0).map((p) => ({ ...p, c: [p.c[0], p.c[1], p.c[2] + 0.12] })), B(0, 0, 2.5, 3.8, 3.8, 0.16, "Roof_Tile"), B(0, 0, 2.7, 2.7, 2.7, 0.2, "Roof_Tile"), B(0, 0, 2.9, 1.5, 1.5, 0.2, "Roof_Tile"), B(0, 0, 3.05, 0.5, 0.5, 0.12, "Roof_Tile")], "garden pavilion summerhouse"),
  I("carport", "Carport", "structure", 3.2, 5.5, 2.6, () => [...legs(3.2, 5.5, 2.4, 0.12, "Paint_Grey", 0), slab(2.4, 3.5, 5.8, 0.14, "Metal_Corrugated")], "car shelter garage"),
  I("garage_single", "Detached garage", "structure", 3.6, 6.0, 2.9, () => [B(0, 0, 1.25, 3.6, 6.0, 2.5, "Wall_Render"), B(0, 0, 2.6, 3.9, 6.3, 0.2, "Roof_Tile"), B(0, 0, 2.8, 2.5, 6.3, 0.18, "Roof_Tile"), B(0, 3.005, 1.1, 2.6, 0.01, 2.2, "Paper_White")], "car shed"),
  I("fence_panel", "Fence panel", "structure", 1.8, 0.1, 1.8, () => fence(1.8, 1.8), "timber boundary privacy"),
  I("fence_low", "Low picket fence", "structure", 1.8, 0.08, 1.0, () => [B(-0.85, 0, 0.5, 0.08, 0.08, 1.0, "Wood_White"), B(0.85, 0, 0.5, 0.08, 0.08, 1.0, "Wood_White"), B(0, 0, 0.3, 1.8, 0.03, 0.06, "Wood_White"), B(0, 0, 0.75, 1.8, 0.03, 0.06, "Wood_White"), ...Array.from({ length: 9 }, (_, i) => B(-0.72 + i * 0.18, 0.02, 0.48, 0.08, 0.02, 0.9, "Wood_White"))], "boundary garden"),
  I("fence_metal", "Metal railing", "structure", 2.0, 0.06, 1.2, () => [B(0, 0, 1.15, 2.0, 0.04, 0.04, "Paint_Black"), B(0, 0, 0.15, 2.0, 0.04, 0.04, "Paint_Black"), ...Array.from({ length: 13 }, (_, i) => B(-0.96 + i * 0.16, 0, 0.62, 0.02, 0.02, 1.2, "Paint_Black"))], "iron fence boundary"),
  I("gate", "Garden gate", "structure", 1.1, 0.1, 1.3, () => [B(-0.5, 0, 0.65, 0.1, 0.1, 1.3, "Wood_Teak"), B(0.5, 0, 0.65, 0.1, 0.1, 1.3, "Wood_Teak"), B(0, 0, 0.6, 0.88, 0.04, 1.05, "Wood_Teak")], "entrance fence"),
  I("gate_drive", "Driveway gate", "structure", 3.6, 0.2, 1.8, () => [B(-1.7, 0, 0.95, 0.2, 0.2, 1.9, "Stone_Grey"), B(1.7, 0, 0.95, 0.2, 0.2, 1.9, "Stone_Grey"), B(-0.8, 0, 0.9, 1.56, 0.05, 1.5, "Paint_Black"), B(0.8, 0, 0.9, 1.56, 0.05, 1.5, "Paint_Black")], "entrance"),
  I("wall_garden", "Garden wall, 3 m", "structure", 3.0, 0.22, 1.2, () => [B(0, 0, 0.58, 3.0, 0.22, 1.16, "Brick_Red"), slab(1.16, 3.06, 0.3, 0.05, "Stone_Sill")], "brick boundary"),
  I("wall_tall", "Tall boundary wall, 3 m", "structure", 3.0, 0.22, 2.0, () => [B(0, 0, 0.98, 3.0, 0.22, 1.96, "Wall_Render"), slab(1.96, 3.06, 0.3, 0.05, "Stone_Sill")], "privacy rendered"),
  I("wall_retaining", "Retaining wall, 3 m", "structure", 3.0, 0.35, 0.8, () => [B(0, 0, 0.4, 3.0, 0.35, 0.8, "Stone_Grey")], "stone terrace"),
  I("wall_free", "Free-standing wall, 2 m", "structure", 2.0, 0.12, 2.4, () => [B(0, 0, 1.2, 2.0, 0.12, 2.4, "Wall_Plaster")], "partition half wall inside"),
  I("column", "Column", "structure", 0.35, 0.35, 2.5, () => [B(0, 0, 0.08, 0.35, 0.35, 0.16, "Stone_Sill"), col(0, 0, 0.16, 0.13, 2.2, "Wall_Plaster"), B(0, 0, 2.43, 0.35, 0.35, 0.14, "Stone_Sill")], "pillar post porch"),
  I("privacy_screen", "Slatted screen", "structure", 1.8, 0.08, 1.8, () => [B(-0.86, 0, 0.9, 0.08, 0.08, 1.8, "Wood_Teak"), B(0.86, 0, 0.9, 0.08, 0.08, 1.8, "Wood_Teak"), ...Array.from({ length: 11 }, (_, i) => B(0, 0, 0.15 + i * 0.16, 1.64, 0.025, 0.09, "Wood_Teak"))], "fence trellis"),
  I("steps_garden", "Garden steps", "structure", 1.2, 1.2, 0.6, () => [0, 1, 2, 3].map((i) => B(0, 0.45 - i * 0.3, 0.075 + i * 0.075, 1.2, 0.3, 0.15 + i * 0.15, "Stone_Grey")), "stairs stoop porch"),
  I("ramp_access", "Access ramp", "structure", 1.2, 3.6, 0.3, () => [0, 1, 2, 3, 4, 5].map((i) => B(0, 1.5 - i * 0.6, 0.025 + i * 0.025, 1.2, 0.6, 0.05 + i * 0.05, "Concrete")), "wheelchair accessible"),
  I("solar_ground", "Ground solar panels", "structure", 3.4, 1.4, 1.6, () => [B(0, 0.2, 0.5, 3.4, 0.9, 0.06, "Glass_Dark"), B(0, -0.3, 1.1, 3.4, 0.9, 0.06, "Glass_Dark"), B(-1.5, -0.5, 0.7, 0.06, 0.06, 1.4, "Metal_Steel"), B(1.5, -0.5, 0.7, 0.06, 0.06, 1.4, "Metal_Steel"), B(-1.5, 0.5, 0.2, 0.06, 0.06, 0.4, "Metal_Steel"), B(1.5, 0.5, 0.2, 0.06, 0.06, 0.4, "Metal_Steel")], "pv array energy"),
  I("heat_pump", "Heat pump", "structure", 1.0, 0.4, 0.9, () => [B(0, 0, 0.5, 1.0, 0.4, 0.8, "Metal_White"), col(-0.15, 0.2, 0.25, 0.28, 0.01, "Plinth_Dark"), slab(0, 1.1, 0.5, 0.1, "Concrete")], "ac air conditioner hvac condenser"),
  I("oil_tank", "Propane tank", "structure", 2.2, 1.0, 1.3, () => [B(0, 0, 0.75, 2.0, 0.95, 0.9, "Paint_White"), B(-0.6, 0, 0.15, 0.2, 0.9, 0.3, "Concrete"), B(0.6, 0, 0.15, 0.2, 0.9, 0.3, "Concrete"), col(0, 0, 1.2, 0.12, 0.1, "Metal_Steel")], "gas oil fuel"),
  // ---- shop, cafe and workplace
  I("cafe_table", "Cafe table + 2 chairs", "work", 1.7, 0.7, 0.92, () => [...rtable(0.33, 0.74, "Wood_Walnut"), ...chair(-0.6, 0, [1, 0], "Paint_Black"), ...chair(0.6, 0, [-1, 0], "Paint_Black")], "restaurant bistro"),
  I("cafe_table_4", "Restaurant table for 4", "work", 2.0, 1.65, 0.92, () => [...table(1.1, 0.75, 0.75, "Wood_Walnut", "Paint_Black"), ...chair(-0.78, 0, [1, 0], "Paint_Black"), ...chair(0.78, 0, [-1, 0], "Paint_Black"), ...chair(0, -0.6, [0, 1], "Paint_Black"), ...chair(0, 0.6, [0, -1], "Paint_Black")], "dining"),
  I("booth", "Booth seating", "work", 1.3, 1.9, 1.1, () => [...table(1.2, 0.7, 0.75, "Wood_Walnut", "Paint_Black"), B(0, -0.75, 0.23, 1.3, 0.45, 0.46, "Fabric_Terracotta"), B(0, -0.92, 0.75, 1.3, 0.1, 0.7, "Fabric_Terracotta"), B(0, 0.75, 0.23, 1.3, 0.45, 0.46, "Fabric_Terracotta"), B(0, 0.92, 0.75, 1.3, 0.1, 0.7, "Fabric_Terracotta")], "restaurant diner"),
  I("bar_counter", "Bar counter", "work", 3.0, 0.7, 1.1, () => [B(0, 0, 0.52, 3.0, 0.6, 1.04, "Wood_Walnut"), slab(1.04, 3.1, 0.75, 0.06, "Worktop_Stone"), B(0, 0.36, 0.2, 3.0, 0.04, 0.04, "Copper")], "pub cafe servery"),
  I("shop_counter", "Shop counter", "work", 1.8, 0.65, 1.2, () => [B(0, 0, 0.45, 1.8, 0.65, 0.9, "Wood_White"), slab(0.9, 1.86, 0.7, 0.04, "Wood_Oak"), B(0.5, 0, 1.08, 0.36, 0.34, 0.26, "Paint_Black")], "till cash register checkout"),
  I("display_fridge", "Display fridge", "work", 1.3, 0.75, 2.0, () => [B(0, -0.05, 1.0, 1.3, 0.65, 2.0, "Paint_Black"), B(0, 0.28, 1.05, 1.2, 0.02, 1.6, "Glass"), B(0, 0.1, 0.9, 1.15, 0.3, 1.2, "Paper_White")], "drinks cooler shop"),
  I("shop_shelf", "Shop shelving", "work", 1.2, 0.5, 1.6, () => [...shelves(1.2, 0.5, 1.6, 4, "Metal_White"), ...[0, 1, 2, 3].map((i) => B(0, 0.04, 0.2 + i * 0.385, 1.0, 0.36, 0.2, ["Plastic_Red", "Plastic_Yellow", "Plastic_Blue", "Plastic_Green"][i]))], "gondola retail"),
  I("clothes_rack_shop", "Clothing rack", "work", 1.5, 0.5, 1.5, () => [col(-0.7, 0, 0, 0.02, 1.5, "Metal_Steel"), col(0.7, 0, 0, 0.02, 1.5, "Metal_Steel"), B(0, 0, 1.48, 1.44, 0.03, 0.03, "Metal_Steel"), B(0, 0, 1.0, 1.2, 0.42, 0.9, "Fabric_Navy")], "retail"),
  I("espresso_bar", "Coffee station", "work", 1.6, 0.65, 1.45, () => [...base(1.6, 0.65, "Wood_Oak", "Paint_Black"), B(-0.3, 0, 1.15, 0.7, 0.5, 0.45, "Metal_Steel"), B(0.5, 0, 1.08, 0.2, 0.25, 0.32, "Paint_Black")], "cafe machine"),
  I("waiting_chairs", "Waiting room chairs", "work", 1.7, 0.6, 0.85, () => [B(0, 0, 0.38, 1.7, 0.05, 0.05, "Metal_Steel"), B(-0.8, 0, 0.2, 0.05, 0.5, 0.4, "Metal_Steel"), B(0.8, 0, 0.2, 0.05, 0.5, 0.4, "Metal_Steel"), ...[-0.56, 0, 0.56].flatMap((x) => [B(x, 0.03, 0.43, 0.5, 0.48, 0.06, "Fabric_Navy"), B(x, -0.22, 0.68, 0.5, 0.05, 0.4, "Fabric_Navy")])], "lobby seats"),
  I("vending", "Vending machine", "work", 0.95, 0.85, 1.85, () => [B(0, 0, 0.925, 0.95, 0.85, 1.85, "Paint_Red"), B(-0.12, 0.427, 1.1, 0.6, 0.004, 1.1, "Glass_Dark"), B(0.32, 0.427, 1.1, 0.16, 0.004, 0.4, "Paint_Grey")], "drinks snacks"),
  I("lockers", "Lockers", "work", 0.9, 0.5, 1.8, () => [B(0, 0, 0.9, 0.9, 0.5, 1.8, "Paint_Blue"), B(-0.15, 0.252, 0.9, 0.004, 0.004, 1.8, "Paint_Black"), B(0.15, 0.252, 0.9, 0.004, 0.004, 1.8, "Paint_Black"), B(0, 0.252, 0.9, 0.9, 0.004, 0.006, "Paint_Black")], "gym school changing"),
  I("massage_table", "Treatment table", "work", 0.7, 1.9, 0.75, () => [B(0, 0, 0.68, 0.7, 1.9, 0.12, "Paper_White"), ...legs(0.7, 1.9, 0.62, 0.05, "Wood_Oak", 0.08)], "clinic spa exam"),
  I("salon_chair", "Salon chair", "work", 0.65, 0.7, 1.1, () => [col(0, 0, 0, 0.3, 0.05, "Metal_Steel"), col(0, 0, 0.05, 0.05, 0.4, "Metal_Steel"), B(0, 0.03, 0.5, 0.55, 0.55, 0.1, "Paint_Black"), B(0, -0.26, 0.82, 0.55, 0.08, 0.55, "Paint_Black")], "barber hair"),
  I("hospital_bed", "Care bed", "work", 1.0, 2.1, 1.0, () => [B(0, 0, 0.45, 0.95, 2.05, 0.1, "Metal_White"), B(0, 0, 0.58, 0.9, 1.95, 0.16, "Fabric_Mattress"), B(0, -1.02, 0.7, 0.95, 0.04, 0.6, "Wood_White"), B(0, 1.02, 0.6, 0.95, 0.04, 0.4, "Wood_White"), ...legs(0.95, 2.05, 0.4, 0.05, "Metal_Steel", 0)], "clinic medical"),
  I("classroom_desk", "School desk + chair", "work", 0.65, 1.0, 0.85, () => [...table(0.65, 0.45, 0.72, "Wood_Oak", "Metal_Steel").map((p) => ({ ...p, c: [p.c[0], p.c[1] - 0.25, p.c[2]] })), ...chair(0, 0.3, [0, -1], "Plastic_Blue", 0.43, 0.38)], "classroom student"),
  I("pallet", "Pallet of boxes", "work", 1.2, 1.0, 1.2, () => [B(0, 0, 0.07, 1.2, 1.0, 0.14, "Wood_Oak"), B(0, 0, 0.65, 1.1, 0.9, 1.0, "Fabric_Beige")], "warehouse stock"),
  I("server_rack", "Server rack", "work", 0.6, 1.0, 2.0, () => [B(0, 0, 1.0, 0.6, 1.0, 2.0, "Paint_Black"), B(0, 0.502, 1.0, 0.5, 0.004, 1.8, "Glass_Dark")], "it data comms"),
];

// every item is measured once: its parts are centred on its own middle and stood on the floor, and w, d, h are
// what the parts really cover (so the footprint in the editor is exactly what the 3D shows)
for (const it of LIST) {
  const ps = it.parts(), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of ps) { const h = p.kind === "cyl" ? [p.r, p.r, p.h / 2] : p.s.map((v) => v / 2); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p.c[i] - h[i]); hi[i] = Math.max(hi[i], p.c[i] + h[i]); } }
  const off = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, Math.min(lo[2], 0)], r3 = (v) => Math.round(v * 1000) / 1000;
  const fixed = ps.map((p) => ({ ...p, c: [p.c[0] - off[0], p.c[1] - off[1], p.c[2] - off[2]] }));
  it.parts = () => fixed; it.w = r3(hi[0] - lo[0]); it.d = r3(hi[1] - lo[1]); it.h = r3(hi[2] - off[2]);
}

export const ITEMS = Object.fromEntries(LIST.map((it) => [it.id, it]));
export const itemList = () => LIST;

/** Find items by words (name, category, search words), best first. An empty query gives the whole category. */
export function searchItems(q, cat = "") {
  const ws = String(q || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  const catName = Object.fromEntries(CATEGORIES);
  return LIST.filter((it) => !cat || it.cat === cat).map((it) => {
    const hay = `${it.name} ${it.tags} ${catName[it.cat]}`.toLowerCase();
    return { it, s: ws.reduce((n, w) => n + (hay.includes(w) ? (it.name.toLowerCase().includes(w) ? 2 : 1) : -9), 0) };
  }).filter((x) => !ws.length || x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.it);
}

const rot2 = (x, y, deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };

/**
 * The solids of a placed item (a prop with src.kind "item"), in plan coordinates: boxes while it is turned by a
 * right angle, eight-cornered solids otherwise, upright cylinders either way. z0 = the floor it stands on.
 * The item's front faces -y at rot 0 (down the page), like every other prop.
 */
export function itemParts(prop, z0 = 0) {
  const it = ITEMS[prop.src?.ref]; if (!it) return [];
  const k = prop.dims?.[0] > 0 ? prop.dims[0] / it.w : 1, rot = (prop.rot || 0) + 180, [px, py] = prop.at, square = Math.abs(rot % 90) < 1e-6;
  const name = `Item_${prop.id}_${it.id}`, out = [];
  for (const p of it.parts()) {
    const c = p.c.map((v) => v * k);
    if (p.kind === "cyl") { const [x, y] = rot2(c[0], c[1], rot), h = p.h * k; out.push({ kind: "cyl", name, group: "furniture", mat: p.mat, c: [px + x, py + y, z0 + c[2] - h / 2], r: p.r * k, h }); continue; }
    const s = p.s.map((v) => v * k), zl = z0 + c[2] - s[2] / 2, zh = z0 + c[2] + s[2] / 2;
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const [x, y] = rot2(c[0] + (a * s[0]) / 2, c[1] + (b * s[1]) / 2, rot); return [px + x, py + y]; });
    if (square) { const xs = q.map((v) => v[0]), ys = q.map((v) => v[1]); out.push({ kind: "box", name, group: "furniture", mat: p.mat, min: [Math.min(...xs), Math.min(...ys), zl], max: [Math.max(...xs), Math.max(...ys), zh] }); }
    else out.push({ kind: "poly", name, group: "furniture", mat: p.mat, verts: [...q.map(([x, y]) => [x, y, zl]), ...q.map(([x, y]) => [x, y, zh])], faces: [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] });
  }
  return out;
}

/** A small isometric picture of an item for the library (SVG text). colours = the scene's material palette. */
export function itemSVG(it, colours, size = 96) {
  const cs = Math.cos(Math.PI / 6), sn = 0.5, P = (x, y, z) => [(x - y) * cs, (x + y) * sn - z];   // viewed from the front right
  const shade = (hex, f) => { const n = parseInt((hex || "#cccccc").slice(1), 16), ch = (s) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f))); return `rgb(${ch(16)},${ch(8)},${ch(0)})`; };
  const faces = [];
  for (const p of it.parts()) {
    const colr = colours[p.mat]?.color || "#cccccc", op = colours[p.mat]?.opacity ?? 1;
    // the picture looks at the item's front: flip y so the front (+y) is towards the viewer
    const cx = p.c[0], cy = p.c[1], cz = p.c[2];
    if (p.kind === "cyl") {
      const zb = cz - p.h / 2, zt = cz + p.h / 2, [ax, ay] = P(cx, cy, zt), [bx, by] = P(cx, cy, zb), rx = p.r * cs * 1.2247, ry = p.r * 0.7071;
      faces.push({ d: cx + cy + (zb + zt) / 2 * 0.01 + zt * 0.5, s: `<path d="M${ax - rx} ${ay}L${bx - rx} ${by}A${rx} ${ry} 0 0 0 ${bx + rx} ${by}L${ax + rx} ${ay}Z" fill="${shade(colr, 0.8)}" fill-opacity="${op}"/><ellipse cx="${ax}" cy="${ay}" rx="${rx}" ry="${ry}" fill="${shade(colr, 1.06)}" fill-opacity="${op}"/>` });
      continue;
    }
    const [hx, hy, hz] = p.s.map((v) => v / 2), pt = (a, b, c) => P(cx + a * hx, cy + b * hy, cz + c * hz).map((v) => +v.toFixed(3)).join(" ");
    const poly = (pts, f) => `<path d="M${pts.join("L")}Z" fill="${shade(colr, f)}" fill-opacity="${op}"/>`;
    faces.push({ d: cx + cy + cz * 0.5 + (hx + hy) * 0.5 + hz * 0.5, s: poly([pt(-1, -1, 1), pt(1, -1, 1), pt(1, 1, 1), pt(-1, 1, 1)], 1.06) + poly([pt(-1, 1, 1), pt(1, 1, 1), pt(1, 1, -1), pt(-1, 1, -1)], 0.86) + poly([pt(1, -1, 1), pt(1, 1, 1), pt(1, 1, -1), pt(1, -1, -1)], 0.7) });
  }
  faces.sort((a, b) => a.d - b.d);
  const ex = (it.w + it.d) / 2 * cs + 0.05, top = -it.h - (it.w + it.d) / 2 * sn * 0 - 0.05, bot = (it.w + it.d) / 2 * sn + 0.05, hgt = bot - top + (it.w + it.d) / 2 * sn;
  const y0 = top - (it.w + it.d) / 2 * sn, side = Math.max(ex * 2, hgt);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${-side / 2} ${y0 - (side - hgt) / 2} ${side} ${side}" aria-hidden="true">${faces.map((f) => f.s).join("")}</svg>`;
}
