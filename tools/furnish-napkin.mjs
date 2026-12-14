// Dresses the napkin building from the item library (src/items.js): cafe tables and a bar, a studio front desk,
// desks, meeting tables and plants on the office floors, planters and benches on the pavement.
// Writes plans/napkin-furnished.plan.json (a sample plan, and the model for the Blender walkthrough film).
//   node tools/furnish-napkin.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { ITEMS } from "../src/items.js";
import { addItem, footprint } from "../src/propsplan.js";
import { buildAll } from "../src/floorplan.js";

let plan = JSON.parse(readFileSync("plans/napkin-building.plan.json", "utf8"));
plan.name = "Napkin building, furnished";
delete plan.props;
// rot: 0 = the item's front faces the street (-y), 90 = faces +x, 180 = faces the back, 270 = faces -x
const put = (level, id, x, y, rot = 0) => { const r = addItem(plan, level, [x, y], ITEMS[id], { rot }); if (r.error) throw new Error(`${id}: ${r.error}`); plan = r.plan; };

// ---- ground floor: the cafe (0..5.6 x 0..6.4, door at x 2.8) and the studio (5.7..11.4, door at x 8.55)
for (const [x, y] of [[1.15, 1.3], [1.15, 3.3], [4.45, 1.3]]) { put(0, "cafe_table", x, y, 0); put(0, "pendant", x, y); }
put(0, "booth", 4.85, 3.9, 90); put(0, "bar_stool", 1.0, 5.15); put(0, "bar_stool", 1.8, 5.15); put(0, "bar_stool", 2.6, 5.15);
put(0, "display_fridge", 3.72, 8.6, 270); put(0, "plant_big", 0.45, 0.45); put(0, "art_wall", 0.06, 2.3, 90); put(0, "street_bin", 5.2, 0.5);
put(0, "reception_desk", 8.55, 4.6, 0); put(0, "office_chair", 8.55, 5.4, 0); put(0, "sofa_2", 6.35, 2.2, 90); put(0, "side_table", 6.3, 3.6);
put(0, "clothes_rack_shop", 10.6, 2.4, 90); put(0, "shop_shelf", 11.1, 4.6, 270); put(0, "mirror_floor", 10.9, 0.9, 315); put(0, "plant_big", 6.2, 0.5);
put(0, "art_wall", 8.55, 6.34, 0); put(0, "floor_lamp", 6.2, 5.9); put(0, "rug_round", 8.55, 2.4);
put(0, "shelf_metal", 8.15, 10.1, 90); put(0, "moving_boxes", 8.3, 9.5); put(0, "water_heater", 9.6, 7.0); put(0, "coat_rack", 6.9, 6.9);
// ---- the pavement in front
for (const x of [0.5, 5.15, 6.2, 10.9]) put(0, "planter_tall", x, -0.75);
put(0, "cafe_table", 1.3, -1.9, 0); put(0, "cafe_table", 4.2, -1.9, 0); put(0, "umbrella", 1.3, -1.9); put(0, "street_bench", 8.55, -2.6, 180);
put(0, "bike_rack", 10.2, -3.0, 0); put(0, "bicycle", 9.8, -3.0, 90); put(0, "bicycle", 10.6, -3.05, 90); put(0, "flower_pots", 7.2, -0.7);
// ---- three office floors
for (const lv of [1, 2, 3]) {
  // Office A (0..5.6 x 0..6.4; sliders at the front x 4.2 and on the left y 3.2)
  put(lv, "monitor_desk", 1.1, 5.55, 0); put(lv, "monitor_desk", 3.0, 5.55, 0); put(lv, "monitor_desk", 1.2, 0.95, 180);
  put(lv, "bookcase_low", 5.4, 2.6, 270); put(lv, "plant_big", 0.45, 4.95); put(lv, "filing", 4.08, 6.0, 0); put(lv, "rug", 2.9, 3.2);
  // Office B (5.7..11.4 x 0..6.4; slider at the front x 7.1)
  put(lv, "desk_l", 10.4, 5.45, 0); put(lv, lv === 2 ? "sofa_l" : "sofa", lv === 2 ? 9.9 : 10.0, 1.2, 180); put(lv, "coffee_round", 9.9, 2.6);
  put(lv, "desk_standing", 6.25, 4.3, 270); put(lv, "bookcase", 8.2, 6.2, 0); put(lv, "plant_stand", 5.95, 0.4); put(lv, "floor_lamp", 11.05, 2.4);
  put(lv, "whiteboard", 11.34, 3.9, 270); put(lv, "armchair", 8.3, 2.3, 315);
  // Meeting room (0..4.1 x 6.5..11.4; slider at the back x 2.05)
  put(lv, "meeting_table", 2.05, 8.7, 0); put(lv, "tv_wall", 0.06, 8.7, 90); put(lv, "plant", 3.75, 6.85); put(lv, "pendant", 2.05, 8.7);
  // Landing, tea point
  put(lv, "plant_small", 6.95, 6.75); put(lv, "art_wall", 7.14, 10.0, 270);
  put(lv, "fridge", 9.5, 11.02, 0); put(lv, "cafe_table", 9.9, 8.4, 90); put(lv, "trash_kitchen", 9.35, 6.8);
}
// roof terrace extras stay as the plan has them (umbrellas, grill, fire pit, planters)

// the plan's own street trees move aside where the pavement furniture now stands
const boxes = plan.props.filter((p) => !p.level).map((p) => { const f = footprint(p), xs = f.map((q) => q[0]), ys = f.map((q) => q[1]); return [Math.min(...xs) - 1.3, Math.min(...ys) - 1.3, Math.max(...xs) + 1.3, Math.max(...ys) + 1.3]; });
const clear = (t) => !boxes.some((b) => t[0] > b[0] && t[0] < b[2] && t[1] > b[1] && t[1] < b[3]);
for (const g of [plan.extras?.garden, plan.extras?.site]) if (Array.isArray(g?.trees)) g.trees = g.trees.filter(clear);

const out = buildAll(plan);   // throws if anything is wrong
writeFileSync("plans/napkin-furnished.plan.json", JSON.stringify(plan));
console.log(`plans/napkin-furnished.plan.json: ${plan.props.length} things placed, ${out.scene.length} solids`);
