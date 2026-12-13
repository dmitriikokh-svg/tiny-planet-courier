# Tiny Planet Courier

Describe a planet in one sentence. A model on [Gonka](https://gonka.ai) inference designs it: the land, the colours, the weather, four or five villages, the people who live there and the parcels they want to send each other. Then you ride a bicycle around the little world delivering them.

Built for [Gonka Showcase](https://gonkashowcase.com) with free tokens from a Gonka inference broker.

## Play

- **W / ↑** ride, **S / ↓** brake, **A D / ← →** steer, **scroll** to zoom out to the whole planet. On a phone: the on-screen buttons.
- **A shift lasts until sundown, 3 minutes.** Follow the arrow to the village with the yellow beam, pick up the parcel, take it where the green beam is. Orders keep coming until the sun sets; each villager has something to say.
- **Tips:** every parcel starts at 20 coins and loses one every 3 seconds, and 3 more each time you bump into a tree, rock or house with it. Roads are fast, grass is half speed, water is a swim, so the route matters. Your best shift on each planet is kept in the browser.
- `?shift=60` in the address makes a shift last 60 seconds (30–900).
- Type a new description ("a frozen moon with ice spires and two fishing villages") and press **Make planet**.
- **Share this planet** copies a link that contains the whole planet, so anyone who opens it rides the same world.

## How it works

```
"a red desert with cactus canyons" ──▶ server.mjs ──▶ Gonka broker (OpenAI-compatible)
                                         │   one JSON planet: palette, terrain, vegetation, light,
                                         │   weather, villages, residents, deliveries
                                         ▼
                            schema.js checks and clamps every field
                                         ▼
               browser: three.js builds the planet from the JSON, deterministically
```

- **The model writes data, not code.** It returns a small JSON description; `public/js/schema.js` (shared by server and browser) clamps every number, checks every colour and enum, and falls back to defaults, so any answer builds a valid planet. A planet in a shared link goes through the same check.
- **The world is procedural.** `world.js` turns the JSON into a flat-shaded low-poly sphere with seeded Perlin noise: hills, ridged mountains, a sea, a road that loops through the villages, instanced trees (pine, broadleaf, cactus, palm, mushroom or crystal), rocks, houses with glowing windows at night, clouds, snow and stars.
- **The bicycle rides on a sphere.** Position and heading are unit vectors rotated together; the bike is pitched between its two wheel contacts and leans into turns. The camera follows from high behind, so the curve of the planet is always in view, and flies in from space on every new planet.
- **One model call per planet**, about 2–3K tokens (5–6 villages, 7–8 orders). Riding costs nothing.
- **Zero dependencies.** A Node 22 server and plain ES modules; three.js is vendored in `public/vendor/` (MIT, see `THREE-LICENSE`). No build step.

## Run it

```bash
cp .env.example .env     # broker URL, key, model
npm start                # http://localhost:3000
```

Without a key, against a fake designer that always returns the same desert:

```bash
npm run mock &
GONKA_BASE_URL=http://127.0.0.1:8787/v1 GONKA_API_KEY=x GONKA_MODEL=mock npm start
```

The built-in planet (Pine Hollow) works with no model at all.

## Deploy

```bash
docker build -t tiny-planet .
docker run -p 3000:3000 --env-file .env tiny-planet
```

Behind a proxy (Render, Caddy, Nginx) set `TRUST_PROXY=1`.

## Settings

| Variable | Default | |
|---|---|---|
| `GONKA_BASE_URL` | — | Broker's OpenAI-compatible base URL, ending in `/v1` |
| `GONKA_API_KEY` | — | Broker API key |
| `GONKA_MODEL` | — | Model ID as the broker lists it |
| `GONKA_FALLBACK_MODEL` | — | Comma-separated models tried in order when the main one is busy |
| `RATE_LIMIT_PER_HOUR` | `30` | Planets per client per hour |
| `MAX_OUTPUT_TOKENS` | `2500` | |
| `MODEL_EXTRAS` | `1` | Ask for JSON mode and no reasoning; `0` to never send them |
| `BUSY_RETRIES` | `3` | Rounds through all models when every one is busy |
| `TRUST_PROXY` | `0` | Use `X-Forwarded-For` for the client IP |

## License

MIT. three.js is MIT, © three.js authors.
