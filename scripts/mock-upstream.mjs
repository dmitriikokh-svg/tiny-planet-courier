#!/usr/bin/env node
// A fake OpenAI-compatible API that always "designs" the same desert planet,
// to try the game without a broker key:
//   node scripts/mock-upstream.mjs &
//   GONKA_BASE_URL=http://127.0.0.1:8787/v1 GONKA_API_KEY=x GONKA_MODEL=mock node server.mjs

import { createServer } from "node:http";

const PLANET = {
  name: "Ember Mesa",
  tagline: "A sun-baked desert of red canyons where four oasis towns trade by bicycle at golden hour.",
  palette: { sky: "#f2c38f", ground: "#c9763f", ground2: "#d89a5a", peaks: "#9a4a2f", road: "#e8d2a0", water: "#3f9fae", foliage: "#5f8f4a", trunk: "#6a4a2a" },
  terrain: { roughness: 0.7, mountains: 0.8, water: 0.08 },
  vegetation: { kind: "cactus", density: 0.45 },
  rocks: 0.8,
  light: "golden",
  weather: "clear",
  villages: [
    { name: "Dustwell", lat: 10, lon: 0, houses: 3, color: "#3f9fae", resident: "Auntie Sol" },
    { name: "Red Hollow", lat: -20, lon: 80, houses: 2, color: "#f2e2b0", resident: "Marek" },
    { name: "Cinder Rest", lat: 30, lon: 170, houses: 4, color: "#5f8f4a", resident: "the Pell sisters" },
    { name: "Oasis End", lat: -15, lon: -95, houses: 2, color: "#d9a23a", resident: "Old Tumbleweed" },
  ],
  deliveries: [
    { from: 0, to: 1, item: "a jar of cactus jam", ask: "Marek's out of jam again. Pedal fast before it melts!", thanks: "Cactus jam! Auntie Sol, you're a legend." },
    { from: 1, to: 2, item: "a bag of canyon salt", ask: "The Pell sisters need salt for their famous stew.", thanks: "Salt! Tonight the stew will sing." },
    { from: 2, to: 3, item: "a pot of stew", ask: "Speaking of stew... take some to Old Tumbleweed.", thanks: "Warm stew in the desert. Best day this month." },
    { from: 3, to: 0, item: "a postcard from the oasis", ask: "Tell Sol the water lilies bloomed.", thanks: "Lilies! I knew they would." },
  ],
};

createServer(async (req, res) => {
  if (!req.url.endsWith("/chat/completions")) {
    res.writeHead(404);
    return res.end();
  }
  for await (const _ of req);
  await new Promise((r) => setTimeout(r, 800));
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(PLANET) } }], usage: { prompt_tokens: 900, completion_tokens: 700 } }));
}).listen(Number(process.env.MOCK_PORT ?? 8787), "127.0.0.1", () => console.log("mock planet designer on http://127.0.0.1:8787/v1"));
