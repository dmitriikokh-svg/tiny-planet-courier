// What a planet is. Shared by the server (to check what the model returns) and
// the browser (to check planets that arrive in a shared link). Anything odd is
// clamped or replaced with a default, so a planet can always be built.

export const VEGETATION = ["pine", "broadleaf", "cactus", "palm", "mushroom", "crystal", "none"];
export const LIGHT = ["day", "golden", "dusk", "night"];
export const WEATHER = ["clear", "cloudy", "foggy", "snow"];

export const DEFAULT_PLANET = {
  name: "Pine Hollow",
  tagline: "A tiny mountain world of pine forests, a dusty loop road and four villages that trade by bicycle.",
  palette: { sky: "#9cc7e8", ground: "#5f8a3a", ground2: "#7a9a45", peaks: "#8a7a68", road: "#b07a45", water: "#3f7fae", foliage: "#2f6b34", trunk: "#5a3b24" },
  terrain: { roughness: 0.55, mountains: 0.7, water: 0.15 },
  vegetation: { kind: "pine", density: 0.75 },
  rocks: 0.5,
  light: "day",
  weather: "cloudy",
  villages: [
    { name: "Mossgate", lat: 18, lon: -20, houses: 3, color: "#c0503a", resident: "Old Bertil" },
    { name: "Ferncross", lat: -14, lon: 70, houses: 2, color: "#3a6fc0", resident: "Ines" },
    { name: "Stonewell", lat: 25, lon: 160, houses: 4, color: "#d9a23a", resident: "the Okafor twins" },
    { name: "Lowbrook", lat: -30, lon: -110, houses: 2, color: "#7a4fb0", resident: "Captain Ruiz" },
  ],
  deliveries: [
    { from: 0, to: 1, item: "a basket of pine honey", ask: "Take this honey to Ines in Ferncross, and mind the bumps!", thanks: "Bertil's honey! I'll trade him my best cheese for this." },
    { from: 1, to: 2, item: "a wheel of goat cheese", ask: "This cheese is for the twins in Stonewell. Ride fast, it's warm out.", thanks: "Cheese! We owe Ines a song. Two songs." },
    { from: 2, to: 3, item: "a hand-drawn map", ask: "Captain Ruiz asked for a map of the far side. Here it is.", thanks: "At last, a map! Now I can finally get lost on purpose." },
    { from: 3, to: 0, item: "a jar of river pebbles", ask: "Bertil collects pebbles. Bring him these, he'll pretend not to be delighted.", thanks: "Pebbles. Hmph. ...They're perfect. Thank you." },
    { from: 0, to: 2, item: "a crate of pine cones", ask: "The twins want cones for their winter fire. Don't drop any!", thanks: "Pine cones! The fire will smell like a forest." },
    { from: 2, to: 1, item: "a fiddle with three strings", ask: "Ines plays better than us. Give her the fiddle before we break it.", thanks: "Three strings is plenty. Thank you, twins!" },
    { from: 1, to: 3, item: "a wool scarf, still warm", ask: "The Captain's always cold by the river. Hurry, it's still warm.", thanks: "Warm wool! Ines, you're a treasure." },
    { from: 3, to: 2, item: "a bottle with a message", ask: "Found it in the brook. Ask the twins to read it, my eyes are bad.", thanks: "It says... 'more cheese please'. Classic Ines." },
  ],
  seed: 1729,
};

const hex = (v, d) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : d);
const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
const str = (v, max, d = "") => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, max) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);

export function sanitizePlanet(p) {
  const D = DEFAULT_PLANET;
  if (!p || typeof p !== "object") return structuredClone(D);
  const pal = p.palette ?? {};
  const out = {
    name: str(p.name, 40, "Nameless"),
    tagline: str(p.tagline, 160),
    palette: Object.fromEntries(Object.keys(D.palette).map((k) => [k, hex(pal[k], D.palette[k])])),
    terrain: {
      roughness: num(p.terrain?.roughness, 0, 1, 0.5),
      mountains: num(p.terrain?.mountains, 0, 1, 0.5),
      water: num(p.terrain?.water, 0, 0.6, 0.15),
    },
    vegetation: { kind: pick(p.vegetation?.kind, VEGETATION, "broadleaf"), density: num(p.vegetation?.density, 0, 1, 0.5) },
    rocks: num(p.rocks, 0, 1, 0.4),
    light: pick(p.light, LIGHT, "day"),
    weather: pick(p.weather, WEATHER, "clear"),
    villages: [],
    deliveries: [],
    seed: Math.floor(num(p.seed, 0, 1e9, Math.random() * 1e9)),
  };

  for (const v of Array.isArray(p.villages) ? p.villages.slice(0, 6) : []) {
    if (!v || typeof v !== "object") continue;
    out.villages.push({
      name: str(v.name, 30, `Village ${out.villages.length + 1}`),
      lat: num(v.lat, -60, 60, 0),
      lon: num(v.lon, -180, 180, out.villages.length * 90),
      houses: Math.round(num(v.houses, 1, 4, 2)),
      color: hex(v.color, "#c0503a"),
      resident: str(v.resident, 30, "a villager"),
    });
  }
  if (out.villages.length < 3) return structuredClone(D);
  spreadVillages(out.villages);

  const n = out.villages.length;
  for (const d of Array.isArray(p.deliveries) ? p.deliveries.slice(0, 10) : []) {
    const from = Math.round(num(d?.from, 0, n - 1, -1));
    const to = Math.round(num(d?.to, 0, n - 1, -1));
    if (from < 0 || to < 0 || from === to) continue;
    out.deliveries.push({
      from,
      to,
      item: str(d.item, 60, "a parcel"),
      ask: str(d.ask, 160, `Please take this to ${out.villages[to].name}.`),
      thanks: str(d.thanks, 160, "Thank you!"),
    });
  }
  if (out.deliveries.length < 2) {
    out.deliveries = out.villages.slice(0, 4).map((v, i, a) => ({ from: i, to: (i + 1) % a.length, item: "a parcel", ask: `Please take this to ${out.villages[(i + 1) % a.length].name}.`, thanks: "Thank you!" }));
  }
  return out;
}

// Villages closer than ~28° would overlap; push them apart along longitude.
function spreadVillages(vs) {
  const MIN = (28 * Math.PI) / 180;
  for (let pass = 0; pass < 20; pass++) {
    let moved = false;
    for (let i = 0; i < vs.length; i++) {
      for (let j = i + 1; j < vs.length; j++) {
        if (angle(vs[i], vs[j]) < MIN) {
          vs[j].lon = ((vs[j].lon + 35 + 180) % 360) - 180;
          moved = true;
        }
      }
    }
    if (!moved) return;
  }
}

export function latLonToDir(lat, lon) {
  const a = (lat * Math.PI) / 180;
  const b = (lon * Math.PI) / 180;
  return [Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)];
}

function angle(a, b) {
  const p = latLonToDir(a.lat, a.lon);
  const q = latLonToDir(b.lat, b.lon);
  return Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
}
