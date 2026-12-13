// Tiny Planet Courier: ride a bicycle around a tiny planet that a Gonka model
// made from one sentence, and deliver parcels between its villages.
import * as THREE from "../vendor/three.module.js";
import { buildWorld, R } from "./world.js";
import { createBike } from "./bike.js";
import { DEFAULT_PLANET, sanitizePlanet } from "./schema.js";

const $ = (id) => document.getElementById(id);

// --- renderer, scene, camera, light -----------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas: $("scene"), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 600);
const hemi = new THREE.HemisphereLight("#cfe8ff", "#6a5a40", 1.1);
const sun = new THREE.DirectionalLight("#fff3dc", 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 120 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
scene.add(hemi, sun, sun.target);

const LIGHTS = {
  day: { sun: "#fff3dc", sunI: 2.4, hemi: ["#cfe8ff", "#6a5a40"], hemiI: 1.1, exposure: 1.0 },
  golden: { sun: "#ffc47a", sunI: 2.3, hemi: ["#ffd9b0", "#6a4a30"], hemiI: 0.9, exposure: 1.0, sky: "#f3b27a" },
  dusk: { sun: "#ff8f6b", sunI: 1.3, hemi: ["#8a7ab8", "#3a2a40"], hemiI: 0.8, exposure: 1.05, sky: "#6d5a8f" },
  night: { sun: "#a9bcff", sunI: 0.7, hemi: ["#3a4a80", "#1a1a2a"], hemiI: 0.7, exposure: 1.2, sky: "#0d1330" },
};

const bike = createBike();
scene.add(bike.root);

// --- state ---------------------------------------------------------------------------------
let planet = null;
let world = null;
// seconds until sundown; ?shift=60 for a quick round
const SHIFT = Math.min(900, Math.max(30, Number(new URLSearchParams(location.search).get("shift")) || 180));
const TIP_MAX = 20, TIP_MIN = 3, BUMP = 3;
const S = {
  p: new THREE.Vector3(), // position on the unit sphere
  f: new THREE.Vector3(), // heading, tangent to the sphere
  speed: 0,
  turn: 0,
  lean: 0,
  order: 0, // how many orders have been handed out; planet.deliveries[order % n]
  phase: "pickup", // pickup | deliver | done
  started: 0, // the shift starts with the first push on the pedals
  orderAt: 0, // when the current order was handed out
  bumps: 0, // bumps during the current order
  bumpCool: 0,
  coins: 0,
  delivered: 0,
};
const keys = new Set();
const touch = { left: false, right: false, go: false, brake: false };

// --- loading a planet ------------------------------------------------------------------------
function loadPlanet(p, { share = true } = {}) {
  planet = sanitizePlanet(p);
  if (world) {
    scene.remove(world.group);
    world.dispose();
  }
  world = buildWorld(planet);
  scene.add(world.group);

  const L = LIGHTS[planet.light];
  const sky = new THREE.Color(L.sky ? new THREE.Color(planet.palette.sky).lerp(new THREE.Color(L.sky), 0.6) : planet.palette.sky);
  scene.background = sky;
  scene.fog = planet.weather === "foggy" ? new THREE.Fog(sky, 12, 55) : new THREE.Fog(sky, 60, 140);
  sun.color.set(L.sun);
  sun.intensity = L.sunI;
  hemi.color.set(L.hemi[0]);
  hemi.groundColor.set(L.hemi[1]);
  hemi.intensity = L.hemiI;
  renderer.toneMappingExposure = L.exposure;

  // start next to the first pickup, facing along the road
  const first = world.villages[planet.deliveries[0].from];
  const other = world.villages[planet.deliveries[0].to];
  S.f.copy(other.dir).sub(first.dir.clone().multiplyScalar(other.dir.dot(first.dir))).normalize();
  S.p.copy(first.dir).addScaledVector(S.f, -0.16).normalize();
  S.f.sub(S.p.clone().multiplyScalar(S.f.dot(S.p))).normalize();
  Object.assign(S, { speed: 0, turn: 0, lean: 0, order: 0, phase: "pickup", started: 0, orderAt: 0, bumps: 0, bumpCool: 0, coins: 0, delivered: 0 });
  bike.setCargo(false);
  snapCamera = true;
  intro = 2.8;

  $("planet-name").textContent = planet.name;
  $("planet-tagline").textContent = planet.tagline;
  $("end").hidden = true;
  say(null);
  renderTasks();
  if (share) history.replaceState(null, "", `#p=${encodePlanet(planet)}`);
}

// --- input ---------------------------------------------------------------------------------------
addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT") return;
  keys.add(e.key.toLowerCase());
  if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(e.key.toLowerCase())) e.preventDefault();
});
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
addEventListener("blur", () => keys.clear());
for (const [id, k] of [["t-left", "left"], ["t-right", "right"], ["t-go", "go"], ["t-brake", "brake"]]) {
  const el = $(id);
  const on = (e) => {
    e.preventDefault();
    touch[k] = true;
  };
  const off = () => (touch[k] = false);
  el.addEventListener("pointerdown", on);
  el.addEventListener("pointerup", off);
  el.addEventListener("pointerleave", off);
  el.addEventListener("pointercancel", off);
}
const pressed = (...ks) => ks.some((k) => keys.has(k));

// --- physics on a sphere -------------------------------------------------------------------------------
const tmp = new THREE.Vector3();
const right = new THREE.Vector3();
function step(dt) {
  if (S.phase === "done") {
    S.speed *= 0.95;
  } else {
    const go = pressed("w", "arrowup") || touch.go;
    const brake = pressed("s", "arrowdown", " ") || touch.brake;
    const steer = (pressed("a", "arrowleft") || touch.left ? 1 : 0) - (pressed("d", "arrowright") || touch.right ? 1 : 0);
    // the road is fast, grass is slow, water is a swim
    const max = { road: 10, land: 5.5, peak: 4, water: 3 }[world.surfaceAt(S.p)];
    if (go) S.speed += (S.speed < max ? 7 : -4) * dt;
    else if (brake) S.speed -= (S.speed > 0 ? 14 : 4) * dt;
    else S.speed -= Math.sign(S.speed) * Math.min(Math.abs(S.speed), 2.2 * dt);
    S.speed = Math.max(-3, Math.min(S.speed, max + 0.5));
    // tight turns when slow, steadier when fast
    const rate = 2.9 - 0.13 * Math.abs(S.speed);
    S.turn += (steer * rate - S.turn) * Math.min(1, dt * 12);
    if (!S.started && Math.abs(S.speed) > 0.2) S.started = S.orderAt = performance.now();
  }

  // steer: rotate the heading around the local up
  const yaw = S.turn * dt * Math.min(1, Math.abs(S.speed) / 1.2) * Math.sign(S.speed || 1);
  right.crossVectors(S.p, S.f);
  S.f.multiplyScalar(Math.cos(yaw)).addScaledVector(right, Math.sin(yaw));
  // move: rotate position and heading together along the great circle
  const h = world.heightAt(S.p);
  const ang = (S.speed * dt) / (R + h);
  tmp.copy(S.p);
  S.p.multiplyScalar(Math.cos(ang)).addScaledVector(S.f, Math.sin(ang)).normalize();
  S.f.multiplyScalar(Math.cos(ang)).addScaledVector(tmp, -Math.sin(ang));
  S.f.sub(tmp.copy(S.p).multiplyScalar(S.f.dot(S.p))).normalize();
  bike.pedal(S.speed * dt);
  S.lean += (-S.turn * Math.min(1, Math.abs(S.speed) / 6) * 0.4 - S.lean) * Math.min(1, dt * 6);

  // bumping into trees, rocks and houses
  S.bumpCool = Math.max(0, S.bumpCool - dt);
  const o = world.hit(S.p);
  if (o) {
    // step back out of it and bounce
    tmp.copy(S.p).sub(o.dir);
    tmp.sub(S.p.clone().multiplyScalar(tmp.dot(S.p))).normalize();
    S.p.addScaledVector(tmp, 0.25 / R).normalize();
    S.f.sub(tmp.clone().multiplyScalar(Math.min(0, S.f.dot(tmp)) * 1.5));
    S.f.sub(tmp.copy(S.p).multiplyScalar(S.f.dot(S.p))).normalize();
    if (Math.abs(S.speed) > 1.5 && !S.bumpCool && S.phase !== "done") {
      S.bumpCool = 0.8;
      if (S.phase === "deliver") {
        S.bumps++;
        pop(`Bump! −${BUMP}`);
      } else pop("Bump!");
      shake = 0.35;
    }
    S.speed *= -0.35;
  }
}

let shake = 0;
function pop(text) {
  const el = $("pop");
  el.textContent = text;
  el.hidden = false;
  el.style.animation = "none";
  void el.offsetWidth;
  el.style.animation = "";
  clearTimeout(el._h);
  el._h = setTimeout(() => (el.hidden = true), 900);
}

// Place the bike on the ground, pitched along the slope between its wheels.
const fwdPt = new THREE.Vector3(), backPt = new THREE.Vector3(), pos = new THREE.Vector3(), fwdV = new THREE.Vector3(), upV = new THREE.Vector3();
const m = new THREE.Matrix4();
function placeBike() {
  const d = 0.55 / R;
  fwdPt.copy(S.p).addScaledVector(S.f, d).normalize();
  backPt.copy(S.p).addScaledVector(S.f, -d).normalize();
  fwdPt.multiplyScalar(R + world.heightAt(fwdPt));
  backPt.multiplyScalar(R + world.heightAt(backPt));
  pos.copy(fwdPt).add(backPt).multiplyScalar(0.5);
  fwdV.copy(fwdPt).sub(backPt).normalize();
  right.crossVectors(S.p, fwdV).normalize();
  upV.crossVectors(fwdV, right).normalize();
  m.makeBasis(right, upV, fwdV); // right = up × forward: the model's +X
  bike.root.position.copy(pos);
  bike.root.quaternion.setFromRotationMatrix(m);
  bike.body.rotation.z = S.lean;
}

// --- camera follows from behind, light follows the camera -------------------------------------
let snapCamera = true;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camUp = new THREE.Vector3();
// High and behind, so the curve of the planet is always in view. Scroll to zoom.
let zoom = 1;
let intro = 0; // seconds left of the fly-in from space
addEventListener("wheel", (e) => (zoom = Math.min(4, Math.max(0.45, zoom * (e.deltaY > 0 ? 1.1 : 0.9)))), { passive: true });
function placeCamera(dt) {
  if (intro > 0) intro = Math.max(0, intro - dt);
  const k0 = intro / 2.8;
  const z = zoom + (6 - zoom) * k0 * k0 * (3 - 2 * k0); // ease from a whole-planet view down to the bike
  const want = tmp.copy(pos).addScaledVector(S.p, 7.5 * z).addScaledVector(S.f, -10 * z);
  const look = new THREE.Vector3().copy(pos).addScaledVector(S.f, 3.5).addScaledVector(S.p, 0.5);
  const k = snapCamera ? 1 : Math.min(1, dt * 4);
  camPos.lerp(want, k);
  camLook.lerp(look, k);
  camUp.lerp(S.p, k).normalize();
  snapCamera = false;
  camera.position.copy(camPos);
  if (shake > 0) {
    shake = Math.max(0, shake - dt);
    camera.position.addScaledVector(S.f, (Math.random() - 0.5) * shake);
    camera.position.addScaledVector(S.p, (Math.random() - 0.5) * shake);
  }
  camera.up.copy(camUp);
  camera.lookAt(camLook);
  sun.target.position.copy(pos);
  right.crossVectors(S.p, S.f);
  sun.position.copy(pos).addScaledVector(S.p, 30).addScaledVector(right, 14).addScaledVector(S.f, 8);
}

// --- the shift: orders until sundown ----------------------------------------------------------
const order = () => planet.deliveries[S.order % planet.deliveries.length];
function currentTarget() {
  if (S.phase === "done") return null;
  return S.phase === "pickup" ? order().from : order().to;
}
function tip() {
  if (!S.orderAt) return TIP_MAX;
  const late = Math.floor((performance.now() - S.orderAt) / 3000); // one coin every 3 s
  return Math.max(TIP_MIN, TIP_MAX - late - S.bumps * BUMP);
}
function timeLeft() {
  return S.started ? Math.max(0, SHIFT - (performance.now() - S.started) / 1000) : SHIFT;
}

function updateGame() {
  if (S.phase !== "done" && S.started && timeLeft() <= 0) {
    S.phase = "done";
    bike.setCargo(false);
    say(null);
    setTimeout(showEnd, 600);
  }
  const t = currentTarget();
  world.villages.forEach((v, i) => {
    v.beam.visible = i === t;
    if (i === t) v.beam.material.color.set(S.phase === "pickup" ? "#ffd84a" : "#6be37a");
  });
  if (t !== null) {
    const v = world.villages[t];
    const dist = Math.acos(Math.min(1, v.dir.dot(S.p)));
    if (dist < 0.075) {
      const d = order();
      if (S.phase === "pickup") {
        S.phase = "deliver";
        bike.setCargo(true);
        say(planet.villages[d.from], d.ask);
      } else {
        const earned = tip();
        S.coins += earned;
        S.delivered++;
        bike.setCargo(false);
        say(planet.villages[d.to], d.thanks, `+${earned} coins`);
        S.order++;
        S.phase = "pickup";
        S.orderAt = performance.now();
        S.bumps = 0;
      }
      renderTasks();
    }
    // HUD arrow: the target's direction in the bike's local frame
    tmp.copy(v.dir).sub(S.p.clone().multiplyScalar(v.dir.dot(S.p)));
    right.crossVectors(S.p, S.f);
    $("arrow").style.transform = `rotate(${Math.atan2(-tmp.dot(right), tmp.dot(S.f))}rad)`;
    $("dist").textContent = `${Math.round(dist * R * 10)} m · tip ${tip()} coins`;
  }
  const left = timeLeft();
  $("clock").textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}`;
  $("clock").classList.toggle("late", S.started && left < 30);
  $("coins").textContent = S.coins;
}

function renderTasks() {
  $("delivered").textContent = S.delivered;
  $("best").textContent = best() ?? "–";
  const list = $("tasks");
  list.innerHTML = "";
  for (let i = 0; i < 4; i++) {
    const d = planet.deliveries[(S.order + i) % planet.deliveries.length];
    const li = document.createElement("li");
    if (i === 0) li.className = "now";
    li.textContent = `${d.item}: ${planet.villages[d.from].name} → ${planet.villages[d.to].name}`;
    list.append(li);
  }
  if (S.phase === "done") $("task").textContent = "Sundown! The shift is over.";
  else {
    const d = order();
    $("task").textContent = S.phase === "pickup" ? `Pick up ${d.item} in ${planet.villages[d.from].name}` : `Deliver ${d.item} to ${planet.villages[d.to].resident} in ${planet.villages[d.to].name}`;
  }
  $("task").dataset.phase = S.phase;
}

let sayTimer = 0;
function say(village, text, extra = "") {
  clearTimeout(sayTimer);
  const b = $("bubble");
  if (!village) {
    b.hidden = true;
    return;
  }
  b.hidden = false;
  $("who").textContent = `${village.resident} · ${village.name}${extra ? ` · ${extra}` : ""}`;
  $("line").textContent = text;
  sayTimer = setTimeout(() => (b.hidden = true), 6000);
}

// best score per planet, in this browser
const bestKey = () => `tiny-planet.best.${planet.name}.${planet.seed}`;
function best() {
  try {
    const v = localStorage.getItem(bestKey());
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
}
function showEnd() {
  const prev = best();
  const record = prev === null || S.coins > prev;
  if (record) {
    try {
      localStorage.setItem(bestKey(), String(S.coins));
    } catch {}
  }
  $("end-planet").textContent = planet.name;
  $("end-coins").textContent = S.coins;
  $("end-delivered").textContent = S.delivered;
  $("end-best").textContent = record ? (prev === null ? "first shift on this planet!" : `new record! (was ${prev})`) : `best ${prev}`;
  $("end").hidden = false;
  renderTasks();
}
$("again").addEventListener("click", () => loadPlanet(planet));

// --- the loop ----------------------------------------------------------------------------------------------------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (world) {
    step(dt);
    placeBike();
    placeCamera(dt);
    updateGame();
    world.update(dt);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// --- making a new planet ----------------------------------------------------------------------------------------
let busy = false;
$("make").addEventListener("submit", async (e) => {
  e.preventDefault();
  const prompt = $("prompt").value.trim();
  if (!prompt || busy) return;
  busy = true;
  $("make-btn").disabled = true;
  const t0 = performance.now();
  const wait = $("wait");
  wait.hidden = false;
  const tick = setInterval(() => ($("wait-s").textContent = `${Math.round((performance.now() - t0) / 1000)}s`), 250);
  try {
    const res = await fetch("/api/planet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    loadPlanet(data.planet);
    const t = data.usage ? (data.usage.prompt_tokens ?? 0) + (data.usage.completion_tokens ?? 0) : null;
    $("usage").textContent = `${t ? `${t.toLocaleString("en-US")} tokens · ` : ""}${(data.ms / 1000).toFixed(1)} s · ${data.model} on Gonka`;
  } catch (err) {
    toast(err.message);
  } finally {
    clearInterval(tick);
    wait.hidden = true;
    busy = false;
    $("make-btn").disabled = false;
    $("prompt").blur();
  }
});
document.querySelectorAll("#ideas button").forEach((b) =>
  b.addEventListener("click", () => {
    $("prompt").value = b.textContent;
    $("make").requestSubmit();
  }),
);
$("share").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    toast("Link copied. Anyone who opens it gets this planet.");
  } catch {
    toast("Copy the address bar to share this planet.");
  }
});

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(t._h);
  t._h = setTimeout(() => (t.hidden = true), 5000);
}

// Planets travel in the URL hash as base64url JSON, so a link is a whole planet.
function encodePlanet(p) {
  const bytes = new TextEncoder().encode(JSON.stringify(p));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function decodePlanet(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
}

let initial = DEFAULT_PLANET;
const m0 = location.hash.match(/^#p=([\w-]+)$/);
if (m0) {
  try {
    initial = decodePlanet(m0[1]);
  } catch {
    toast("That planet link is broken; here's Pine Hollow instead.");
  }
}
loadPlanet(initial, { share: Boolean(m0) });
fetch("/api/config")
  .then((r) => r.json())
  .then((c) => ($("usage").textContent = `planets by ${c.model} on Gonka`))
  .catch(() => {});
requestAnimationFrame(frame);
