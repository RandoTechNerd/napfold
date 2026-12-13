// Writes plans/napkin-building.plan.json: the four-storey building from the napfold.com hero, as a real plan
// (cafe + studio on the ground floor, offices above, stair core at the back, flat roof). node tools/make-napkin-plan.mjs
import { writeFileSync } from "node:fs";

const W = 11.4;   // inside faces; with 0.3 m outside walls the block is 12.0 m square, as the hero's dimension says
const back = 6.5;
const groundRooms = [
  { id: "cafe", name: "Cafe", finish: "vinyl", rects: [[0, 0, 5.6, 6.4]] },
  { id: "studio", name: "Studio", finish: "laminate", rects: [[5.7, 0, W, 6.4]] },
  { id: "kitchen", name: "Cafe kitchen", finish: "vinyl", rects: [[0, back, 4.1, W]] },
  { id: "lobby", name: "Lobby", finish: "vinyl", rects: [[4.2, back, 7.2, W]] },
  { id: "wc", name: "WC", finish: "vinyl", rects: [[7.3, back, 9.0, 9.0]] },
  { id: "store", name: "Store", finish: "vinyl", rects: [[7.3, 9.1, 9.0, W]] },
  { id: "plant", name: "Plant room", finish: "vinyl", rects: [[9.1, back, W, W]] },
];
const groundOpenings = [
  { id: "e-cafe", type: "entry", room: "cafe", side: "bottom", at: 2.8, width: 1.8 },
  { id: "e-studio", type: "entry", room: "studio", side: "bottom", at: 8.55, width: 1.8 },
  { id: "e-lobby", type: "entry", room: "lobby", side: "top", at: 6.75, width: 0.8 },
  { id: "w-cafe-1", type: "window", room: "cafe", side: "bottom", at: 0.85, width: 1.2 },
  { id: "w-cafe-2", type: "window", room: "cafe", side: "bottom", at: 4.75, width: 1.2 },
  { id: "w-cafe-l", type: "window", room: "cafe", side: "left", at: 3.2, width: 2.4 },
  { id: "w-studio-1", type: "window", room: "studio", side: "bottom", at: 6.6, width: 1.2 },
  { id: "w-studio-2", type: "window", room: "studio", side: "bottom", at: 10.5, width: 1.2 },
  { id: "w-studio-r", type: "window", room: "studio", side: "right", at: 3.2, width: 2.4 },
  { id: "w-kitchen", type: "window", room: "kitchen", side: "left", at: 9.0, width: 1.2 },
  { id: "w-kitchen-b1", type: "window", room: "kitchen", side: "top", at: 1.1, width: 1.2 },
  { id: "w-kitchen-b2", type: "window", room: "kitchen", side: "top", at: 3.0, width: 1.2 },
  { id: "w-store-b", type: "window", room: "store", side: "top", at: 8.15, width: 0.8 },
  { id: "w-plant-b", type: "window", room: "plant", side: "top", at: 10.25, width: 1.2 },
  { id: "d-kitchen", type: "door", from: "cafe", to: "kitchen", at: 2.0, width: 0.9 },
  { id: "d-cafe-lobby", type: "door", from: "lobby", to: "cafe", at: 4.9, width: 0.9 },
  { id: "d-studio-lobby", type: "door", from: "lobby", to: "studio", at: 6.5, width: 0.9 },
  { id: "d-wc", type: "door", from: "lobby", to: "wc", at: 7.6, width: 0.8 },
  { id: "d-store", type: "door", from: "lobby", to: "store", at: 10.2, width: 0.8 },
  { id: "d-plant", type: "door", from: "store", to: "plant", at: 10.2, width: 0.8 },
];
// a commercial dog-leg: 22 risers of 159 mm, 280 mm treads, two 1.0 m flights and a half landing (see src/stairs.js)
const stair = (id, room) => ({ id, type: "stair", shape: "u", room, rect: [4.25, 7.2, 6.35, 11.28], dir: "n" });
const wcFix = (p) => [
  { id: `${p}wc-pan`, type: "wc", room: `${p}wc`, rect: [7.4, 6.6, 7.8, 7.25], h: 0.42 },
  { id: `${p}wc-basin`, type: "basin", room: `${p}wc`, rect: [8.4, 6.6, 8.9, 7.05], h: 0.85 },
];
const groundFixtures = [
  stair("stair-0", "lobby"), ...wcFix(""),
  { id: "cafe-bar", type: "counter", room: "cafe", rect: [0.3, 5.75, 4.4, 6.35], h: 1.05 },
  { id: "kitchen-run", type: "counter", room: "kitchen", rect: [0.05, 10.75, 4.05, 11.35], h: 0.9 },
  { id: "kitchen-tall", type: "tall", room: "kitchen", rect: [3.4, 6.6, 4.05, 7.25], h: 2.1 },
  { id: "plant-boiler", type: "boiler", room: "plant", rect: [10.6, 10.8, 11.35, 11.35], h: 0.9, z: 1.2 },
  { id: "plant-cyl", type: "cylinder", room: "plant", rect: [10.7, 6.6, 11.35, 7.25], h: 1.6 },
];

function officeFloor(n, name, withStair) {
  const p = `l${n}-`;
  const rooms = [
    { id: `${p}offA`, name: "Office A", finish: "carpet", rects: [[0, 0, 5.6, 6.4]] },
    { id: `${p}offB`, name: "Office B", finish: "carpet", rects: [[5.7, 0, W, 6.4]] },
    { id: `${p}meet`, name: "Meeting room", finish: "carpet", rects: [[0, back, 4.1, W]] },
    { id: `${p}landing`, name: "Landing", finish: "vinyl", rects: [[4.2, back, 7.2, W]] },
    { id: `${p}wc`, name: "WC", finish: "vinyl", rects: [[7.3, back, 9.0, 9.0]] },
    { id: `${p}store`, name: "Store", finish: "vinyl", rects: [[7.3, 9.1, 9.0, W]] },
    { id: `${p}tea`, name: "Tea point", finish: "vinyl", rects: [[9.1, back, W, W]] },
  ];
  const openings = [
    { id: `${p}w-a1`, type: "window", room: `${p}offA`, side: "bottom", at: 1.4, width: 1.8 },
    { id: `${p}s-a`, type: "slider", room: `${p}offA`, side: "bottom", at: 4.2, width: 2.0 },
    { id: `${p}s-al`, type: "slider", room: `${p}offA`, side: "left", at: 3.2, width: 2.0 },
    { id: `${p}s-b`, type: "slider", room: `${p}offB`, side: "bottom", at: 7.1, width: 2.0 },
    { id: `${p}w-b2`, type: "window", room: `${p}offB`, side: "bottom", at: 9.95, width: 1.8 },
    { id: `${p}w-br`, type: "window", room: `${p}offB`, side: "right", at: 3.2, width: 2.4 },
    { id: `${p}w-meet`, type: "window", room: `${p}meet`, side: "left", at: 9.0, width: 1.8 },
    { id: `${p}s-meet`, type: "slider", room: `${p}meet`, side: "top", at: 2.05, width: 2.0 },
    { id: `${p}w-store-t`, type: "window", room: `${p}store`, side: "top", at: 8.15, width: 0.9 },
    { id: `${p}w-tea-t`, type: "window", room: `${p}tea`, side: "top", at: 10.25, width: 1.4 },
    { id: `${p}w-tea`, type: "window", room: `${p}tea`, side: "right", at: 9.0, width: 1.2 },
    { id: `${p}w-land`, type: "window", room: `${p}landing`, side: "top", at: 5.3, width: 1.6 },
    { id: `${p}d-a`, type: "door", from: `${p}landing`, to: `${p}offA`, at: 4.9, width: 0.9 },
    { id: `${p}d-b`, type: "door", from: `${p}landing`, to: `${p}offB`, at: 6.5, width: 0.9 },
    { id: `${p}d-meet`, type: "door", from: `${p}offA`, to: `${p}meet`, at: 2.0, width: 0.9 },
    { id: `${p}d-wc`, type: "door", from: `${p}landing`, to: `${p}wc`, at: 7.6, width: 0.8 },
    { id: `${p}d-store`, type: "door", from: `${p}landing`, to: `${p}store`, at: 10.2, width: 0.8 },
    { id: `${p}d-tea`, type: "door", from: `${p}store`, to: `${p}tea`, at: 10.2, width: 0.8 },
  ];
  const fixtures = [
    ...(withStair ? [stair(`${p}stair`, `${p}landing`)] : []), ...wcFix(p),
    { id: `${p}tea-run`, type: "counter", room: `${p}tea`, rect: [10.75, 7.6, 11.35, 10.9], h: 0.9 },
  ];
  return { id: `level${n}`, name, rooms, openings, fixtures };
}

const plan = {
  name: "Napkin building",
  subtitle: "Four storeys: cafe and studio, three office floors, flat roof",
  source: "",
  units: "m",
  north: "up",
  reading: [
    "The building from the napfold.com fold demo, drawn as a plan: a 12.0 m square block, 0.3 m outside walls.",
    "Ground floor: cafe and studio on the street (bottom of the page), cafe kitchen, lobby with the stair, WC, store and plant room behind.",
    "Three office floors above, each with two offices, a meeting room, WC, store and tea point round the stair core. Flat roof.",
    "Ceilings are 3.2 m on every floor; the demo's taller shopfront storey is not modelled.",
    "Stairs: a dog-leg in the core, 22 risers of 159 mm and 280 mm treads, sized to the commercial stair rules.",
  ],
  settings: { use: "commercial", looks: { wall: "render" }, ceiling: 3.2, extWall: 0.3, extType: "cavity", intType: "stud", doorH: 2.1, sill: 0.7, head: 2.7, waste: 0.1, region: "uk", furnish: true,
    roof: { type: "flat", pitch: 0, overhang: 0.15, thick: 0.3 } },
  rooms: groundRooms,
  openings: groundOpenings,
  fixtures: groundFixtures,
  labels: [{ text: "12.0", what: "overall outside width", target: "overall", axis: "x", value: 11.4 }],
  questions: [],
  decks: [],
  // the hero's extras: balconies with sliding doors behind them, metal awnings over the shopfront, a rooftop
  // terrace round a glass pavilion, and the street: pavement, curb, trees and a ramp down to the garage
  extras: {
    balconies: [1, 2, 3].flatMap((level) => [
      { level, side: "bottom", at: 4.2, width: 2.6, depth: 1.3 },
      { level, side: "bottom", at: 7.1, width: 2.6, depth: 1.3 },
      { level, side: "left", at: 3.2, width: 2.6, depth: 1.3 },
      { level, side: "top", at: 2.05, width: 2.6, depth: 1.3 },
    ]),
    awnings: [
      { side: "bottom", at: 2.8, width: 5.2, depth: 1.05, z: 2.95, sign: "CAFE" },
      { side: "bottom", at: 8.55, width: 5.2, depth: 1.05, z: 2.95, sign: "STUDIO" },
    ],
    roof: {
      rail: true, deck: [0.1, 0.1, 11.3, 11.3],
      items: [
        { type: "pavilion", rect: [4.0, 6.9, 7.1, 11.3], h: 2.7 },   // round the stairwell; its door lines up with the top step
        { type: "turf", rect: [8.0, 6.6, 11.0, 10.8] },
        { type: "umbrella", at: [1.9, 1.9] }, { type: "umbrella", at: [5.6, 2.2] }, { type: "umbrella", at: [9.3, 2.4] },
        { type: "grill", at: [1.2, 9.8] }, { type: "firepit", at: [2.0, 6.0] },
        { type: "planter", rect: [0.25, 4.0, 0.75, 8.0] },
      ],
    },
    site: {
      paving: 3.2, curb: true,
      trees: [[0.6, -2.0], [5.7, -2.0], [10.8, -2.0], [-2.1, 1.0], [-2.1, 8.0]],
      ramp: { side: "right", at: 3.4, width: 3.4, length: 7.5, depth: 3.0 },
    },
  },
  groundName: "Ground floor",
  levels: [officeFloor(1, "First floor", true), officeFloor(2, "Second floor", true), officeFloor(3, "Third floor", true)]   // the top flight comes up through the roof into the pavilion,
};
writeFileSync("plans/napkin-building.plan.json", JSON.stringify(plan, null, 1) + "\n");
console.log("plans/napkin-building.plan.json written");
