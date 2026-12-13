// Builds a tiny planet from a (sanitized) planet description.
import * as THREE from "../vendor/three.module.js";
import { perlin3, fbm, rng } from "./noise.js";
import { latLonToDir } from "./schema.js";

export const R = 22; // planet radius in world units

const ROAD_HALF = 0.045; // road half-width, radians (~1 unit)
const VILLAGE_R = 0.13; // flattened area around a village, radians

export function buildWorld(planet) {
  const pal = planet.palette;
  const noise = perlin3(planet.seed);
  const noise2 = perlin3(planet.seed + 7);
  const rand = rng(planet.seed + 13);
  const { roughness, mountains, water } = planet.terrain;
  const seaLevel = -0.9 + water * 2.0; // height of the sea; terrain below it is water

  const villageDirs = planet.villages.map((v) => new THREE.Vector3(...latLonToDir(v.lat, v.lon)));
  const road = buildRoad(villageDirs);

  // --- the shape of the land --------------------------------------------------
  const raw = (x, y, z) => {
    const hills = fbm(noise, x * 1.7, y * 1.7, z * 1.7, 4) * (0.6 + roughness * 2.2);
    const ridge = 1 - Math.abs(fbm(noise2, x * 1.2 + 5, y * 1.2, z * 1.2, 3) * 2);
    const mask = Math.max(0, fbm(noise2, x * 0.8 - 3, y * 0.8, z * 0.8, 2) * 2.2 + 0.1);
    return hills + Math.pow(Math.max(0, ridge), 3) * mask * mountains * 6.5;
  };
  const gentle = (x, y, z) => fbm(noise, x * 1.7, y * 1.7, z * 1.7, 1) * 0.5;
  const villageH = villageDirs.map((d) => Math.max(gentle(d.x, d.y, d.z), seaLevel + 0.25));
  const obstacles = []; // { dir, cos }: things a bicycle bumps into

  // Everything the game needs to know about one point of the surface.
  function sample(x, y, z) {
    let h = raw(x, y, z);
    let kind = 0; // 0 land, 1 road, 2 water, 3 peak
    const roadCos = road.nearestCos(x, y, z);
    const roadW = smooth(Math.cos(ROAD_HALF * 2.2), Math.cos(ROAD_HALF), roadCos);
    if (roadW > 0) {
      const rh = Math.max(gentle(x, y, z), seaLevel + 0.2);
      h = h + (rh - h) * roadW;
      if (roadW > 0.55) kind = 1;
    }
    for (let i = 0; i < villageDirs.length; i++) {
      const d = villageDirs[i];
      const c = d.x * x + d.y * y + d.z * z;
      const w = smooth(Math.cos(VILLAGE_R * 1.6), Math.cos(VILLAGE_R), c);
      if (w > 0) h = h + (villageH[i] - h) * w;
    }
    if (h < seaLevel && kind !== 1) {
      h = seaLevel;
      kind = 2;
    } else if (kind === 0 && h > 1.6 + (1 - mountains)) kind = 3;
    return { h, kind };
  }

  const group = new THREE.Group();

  // --- terrain mesh: flat-shaded low poly, one colour per face ------------------
  const geo = new THREE.IcosahedronGeometry(1, 52);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cache = new Map();
  const samples = new Array(pos.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    const key = `${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)}`;
    let s = cache.get(key);
    if (!s) cache.set(key, (s = sample(v.x, v.y, v.z)));
    samples[i] = s;
    v.multiplyScalar(R + s.h);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  const cLand = new THREE.Color(pal.ground), cLand2 = new THREE.Color(pal.ground2), cRoad = new THREE.Color(pal.road);
  const cWater = new THREE.Color(pal.water), cPeak = new THREE.Color(pal.peaks), tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    const a = samples[i], b = samples[i + 1], c = samples[i + 2];
    const kinds = [a.kind, b.kind, c.kind];
    const h = (a.h + b.h + c.h) / 3;
    v.fromBufferAttribute(pos, i).normalize();
    if (kinds.every((k) => k === 2)) tmp.copy(cWater);
    else if (kinds.filter((k) => k === 1).length >= 2) tmp.copy(cRoad).offsetHSL(0, 0, (rand() - 0.5) * 0.04);
    else if (kinds.filter((k) => k === 3).length >= 2) tmp.copy(cPeak).offsetHSL(0, 0, (rand() - 0.5) * 0.08 + Math.min(0.12, (h - 2) * 0.03));
    else {
      const m = Math.min(1, Math.max(0, noise(v.x * 3 + 9, v.y * 3, v.z * 3) * 1.5 + 0.5));
      tmp.copy(cLand).lerp(cLand2, m).offsetHSL(0, 0, (rand() - 0.5) * 0.05);
      if (kinds.includes(2)) tmp.lerp(new THREE.Color("#d8c99a"), 0.6); // beach
    }
    for (let k = 0; k < 3; k++) colors.set([tmp.r, tmp.g, tmp.b], (i + k) * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 }));
  terrain.receiveShadow = true;
  terrain.castShadow = true;
  group.add(terrain);

  if (water > 0.02) {
    const sea = new THREE.Mesh(
      new THREE.IcosahedronGeometry(R + seaLevel + 0.03, 24),
      new THREE.MeshStandardMaterial({ color: cWater, transparent: true, opacity: 0.55, roughness: 0.25, metalness: 0.1, flatShading: true }),
    );
    group.add(sea);
  }

  // --- helpers for placing things --------------------------------------------------
  const surface = (d, lift = 0) => d.clone().multiplyScalar(R + sample(d.x, d.y, d.z).h + lift);
  const orient = (obj, d, yaw = 0) => {
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    obj.rotateY(yaw);
  };
  const randomDir = () => {
    const u = rand() * 2 - 1, t = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
    return new THREE.Vector3(s * Math.cos(t), u, s * Math.sin(t));
  };
  const clearOf = (d, roadGap = 0.09, villageGap = VILLAGE_R + 0.05) => {
    if (road.nearestCos(d.x, d.y, d.z) > Math.cos(roadGap)) return false;
    return villageDirs.every((vd) => vd.dot(d) < Math.cos(villageGap));
  };

  // --- vegetation --------------------------------------------------------------------
  const kind = planet.vegetation.kind;
  if (kind !== "none" && planet.vegetation.density > 0.02) {
    const parts = treeParts(kind, pal);
    const count = Math.round(80 + planet.vegetation.density * 620);
    const mats = [];
    for (let tries = 0; mats.length < count && tries < count * 6; tries++) {
      const d = randomDir();
      const s = sample(d.x, d.y, d.z);
      if (s.kind === 2 || s.kind === 1 || (s.kind === 3 && kind !== "pine" && kind !== "crystal")) continue;
      if (fbm(noise2, d.x * 2.5, d.y * 2.5 + 4, d.z * 2.5, 2) < -0.12) continue; // clearings
      if (!clearOf(d)) continue;
      const o = new THREE.Object3D();
      o.position.copy(d).multiplyScalar(R + s.h - 0.05);
      orient(o, d, rand() * Math.PI * 2);
      const sc = 0.65 + rand() * 0.7;
      o.scale.setScalar(sc);
      o.updateMatrix();
      mats.push(o.matrix.clone());
      obstacles.push({ dir: d.clone(), cos: Math.cos((0.3 * sc + 0.25) / R) });
    }
    for (const part of parts) {
      const mesh = new THREE.InstancedMesh(part.geo, part.mat, mats.length);
      const c = new THREE.Color();
      mats.forEach((m, i) => {
        mesh.setMatrixAt(i, m);
        if (part.vary) mesh.setColorAt(i, c.copy(part.mat.color).offsetHSL((rand() - 0.5) * 0.03, 0, (rand() - 0.5) * 0.1));
      });
      if (part.vary) {
        part.mat.color.set("#ffffff"); // the instance colour carries it
        mesh.instanceColor.needsUpdate = true;
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  // --- rocks -----------------------------------------------------------------------------
  const rockCount = Math.round(planet.rocks * 110);
  if (rockCount) {
    const rockGeo = new THREE.DodecahedronGeometry(0.5, 0);
    const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ color: "#ffffff", flatShading: true, roughness: 1 }), rockCount);
    const c = new THREE.Color();
    let n = 0;
    for (let tries = 0; n < rockCount && tries < rockCount * 8; tries++) {
      const d = randomDir();
      const s = sample(d.x, d.y, d.z);
      if (s.kind === 2 || !clearOf(d, 0.07, VILLAGE_R)) continue;
      const o = new THREE.Object3D();
      o.position.copy(d).multiplyScalar(R + s.h);
      orient(o, d, rand() * 6.28);
      o.rotateX(rand() * 0.6);
      const k = 0.4 + rand() * (s.kind === 3 ? 2.2 : 1.1);
      o.scale.set(k * (0.8 + rand() * 0.5), k * (0.6 + rand() * 0.5), k);
      o.updateMatrix();
      rocks.setMatrixAt(n, o.matrix);
      obstacles.push({ dir: d.clone(), cos: Math.cos((0.42 * k + 0.25) / R) });
      rocks.setColorAt(n, c.set(pal.peaks).offsetHSL(0, -0.05, (rand() - 0.6) * 0.15));
      n++;
    }
    rocks.count = n;
    rocks.castShadow = rocks.receiveShadow = true;
    group.add(rocks);
  }

  // --- villages: houses and a marker beam ---------------------------------------------------
  const night = planet.light === "night" || planet.light === "dusk";
  const villages = planet.villages.map((vd, i) => {
    const d = villageDirs[i];
    const g = new THREE.Group();
    const wallMat = new THREE.MeshStandardMaterial({ color: "#efe4cf", flatShading: true, roughness: 0.9 });
    const roofMat = new THREE.MeshStandardMaterial({ color: vd.color, flatShading: true, roughness: 0.8 });
    const winMat = new THREE.MeshStandardMaterial({ color: "#ffd27a", emissive: "#ffb347", emissiveIntensity: night ? 2.2 : 0.2 });
    // a tangent frame around the village centre
    const t1 = new THREE.Vector3(0, 1, 0).cross(d);
    if (t1.lengthSq() < 1e-4) t1.set(1, 0, 0);
    t1.normalize();
    const t2 = d.clone().cross(t1).normalize();
    const placed = [];
    for (let k = 0; k < vd.houses; k++) {
      // houses stand beside the road, never on it, and not on each other
      let a = 0, hd = null;
      for (let tries = 0; tries < 40; tries++) {
        a = rand() * Math.PI * 2;
        const off = 0.06 + rand() * 0.03;
        const c = d.clone().add(t1.clone().multiplyScalar(Math.cos(a) * off)).add(t2.clone().multiplyScalar(Math.sin(a) * off)).normalize();
        if (road.nearestCos(c.x, c.y, c.z) > Math.cos(ROAD_HALF + 0.045)) continue;
        if (placed.some((p) => p.dot(c) > Math.cos(0.06))) continue;
        hd = c;
        break;
      }
      if (!hd) continue;
      placed.push(hd);
      const house = new THREE.Group();
      const w = 1.1 + rand() * 0.5, h = 0.8 + rand() * 0.5;
      const walls = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.9), wallMat);
      walls.position.y = h / 2;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.82, 0.7, 4), roofMat);
      roof.position.y = h + 0.35;
      roof.rotation.y = Math.PI / 4;
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.04), winMat);
      win.position.set(w * 0.2, h * 0.55, w * 0.45 + 0.01);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.4, 0.04), new THREE.MeshStandardMaterial({ color: "#5a3b24" }));
      door.position.set(-w * 0.18, 0.2, w * 0.45 + 0.01);
      house.add(walls, roof, win, door);
      house.position.copy(surface(hd, -0.02));
      obstacles.push({ dir: hd.clone(), cos: Math.cos((w * 0.62 + 0.25) / R) });
      orient(house, hd, Math.atan2(Math.cos(a), Math.sin(a)) + Math.PI);
      house.traverse((o) => {
        if (o.isMesh) o.castShadow = o.receiveShadow = true;
      });
      g.add(house);
    }
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 0.9, 14, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: "#ffd84a", transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.copy(surface(d, 7));
    orient(beam, d);
    beam.visible = false;
    g.add(beam);
    group.add(g);
    return { dir: d, center: surface(d), beam };
  });

  // --- sky, clouds, weather ------------------------------------------------------------------
  const clouds = new THREE.Group();
  const nClouds = { clear: 6, cloudy: 16, foggy: 10, snow: 18 }[planet.weather];
  const cloudMat = new THREE.MeshStandardMaterial({ color: planet.weather === "snow" ? "#eef3f8" : "#ffffff", emissive: "#ffffff", emissiveIntensity: 0.35, flatShading: true, roughness: 1 });
  for (let i = 0; i < nClouds; i++) {
    const c = new THREE.Group();
    for (let k = 0; k < 3 + Math.floor(rand() * 3); k++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9 + rand() * 0.9, 0), cloudMat);
      puff.scale.y = 0.55; // flat, wide clouds
      puff.position.set((k - 2) * 1.3, rand() * 0.3, (rand() - 0.5) * 1.6);
      c.add(puff);
    }
    const d = randomDir();
    c.position.copy(d).multiplyScalar(R + 15 + rand() * 6);
    orient(c, d, rand() * 6.28);
    c.castShadow = true;
    c.traverse((o) => (o.castShadow = true));
    clouds.add(c);
  }
  group.add(clouds);

  let snow = null;
  if (planet.weather === "snow") {
    const n = 1500;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const d = randomDir().multiplyScalar(R + 1 + rand() * 14);
      p.set([d.x, d.y, d.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    snow = new THREE.Points(g, new THREE.PointsMaterial({ color: "#ffffff", size: 0.12 }));
    group.add(snow);
  }

  let stars = null;
  if (planet.light === "night") {
    const n = 1200;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const d = randomDir().multiplyScalar(160 + rand() * 40);
      p.set([d.x, d.y, d.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    stars = new THREE.Points(g, new THREE.PointsMaterial({ color: "#ffffff", size: 0.6, sizeAttenuation: true }));
    group.add(stars);
  }

  function update(dt) {
    clouds.rotation.y += dt * 0.01;
    clouds.rotation.x += dt * 0.004;
    if (snow) {
      // flakes drift towards the ground and start again high up
      const a = snow.geometry.attributes.position;
      for (let i = 0; i < a.count; i++) {
        v.fromBufferAttribute(a, i);
        const r = v.length() - dt * 1.2;
        v.setLength(r < R ? R + 15 : r);
        a.setXYZ(i, v.x, v.y, v.z);
      }
      a.needsUpdate = true;
    }
  }

  return {
    group,
    villages,
    seaLevel,
    heightAt: (d) => sample(d.x, d.y, d.z).h,
    surfaceAt: (d) => ["land", "road", "water", "peak"][sample(d.x, d.y, d.z).kind],
    // the obstacle the point is inside of, if any
    hit(d) {
      for (const o of obstacles) if (o.dir.dot(d) > o.cos) return o;
      return null;
    },
    update,
    dispose() {
      group.traverse((o) => {
        o.geometry?.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      });
    },
  };
}

// A loop of roads through the villages, nearest neighbour first, sampled as
// points on the unit sphere so "how far is the road" is one max(dot).
function buildRoad(dirs) {
  const order = [0];
  const left = new Set(dirs.map((_, i) => i).slice(1));
  while (left.size) {
    const last = dirs[order.at(-1)];
    let best = -1, bestDot = -2;
    for (const i of left) if (dirs[i].dot(last) > bestDot) (bestDot = dirs[i].dot(last)), (best = i);
    order.push(best);
    left.delete(best);
  }
  const pts = [];
  for (let k = 0; k < order.length; k++) {
    const a = dirs[order[k]], b = dirs[order[(k + 1) % order.length]];
    const ang = a.angleTo(b);
    // a lazy S-curve so the road wanders instead of following the great circle
    const side = a.clone().cross(b).normalize();
    const steps = Math.max(2, Math.ceil(ang / 0.015));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const p = slerp(a, b, t).addScaledVector(side, Math.sin(t * Math.PI * 2) * 0.12 * ang).normalize();
      pts.push(p.x, p.y, p.z);
    }
  }
  const P = new Float32Array(pts);
  return {
    points: P,
    nearestCos(x, y, z) {
      let best = -1;
      for (let i = 0; i < P.length; i += 3) {
        const c = P[i] * x + P[i + 1] * y + P[i + 2] * z;
        if (c > best) best = c;
      }
      return best;
    },
  };
}

function slerp(a, b, t) {
  const ang = a.angleTo(b);
  if (ang < 1e-5) return a.clone();
  const s = Math.sin(ang);
  return a.clone().multiplyScalar(Math.sin((1 - t) * ang) / s).addScaledVector(b, Math.sin(t * ang) / s);
}

function smooth(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

// --- trees ---------------------------------------------------------------------------------
function merge(geos) {
  const parts = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const count = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(count * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, o);
    o += g.attributes.position.array.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}
const at = (g, x, y, z, rx = 0, rz = 0) => {
  g.rotateX(rx);
  g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
};

function treeParts(kind, pal) {
  const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.9, ...extra });
  const trunk = { mat: std(pal.trunk) };
  const crown = { mat: std(pal.foliage), vary: true };
  switch (kind) {
    case "pine":
      trunk.geo = at(new THREE.CylinderGeometry(0.09, 0.13, 0.6, 5), 0, 0.3, 0);
      crown.geo = merge([at(new THREE.ConeGeometry(0.7, 1.3, 7), 0, 1.0, 0), at(new THREE.ConeGeometry(0.5, 1.0, 7), 0, 1.6, 0), at(new THREE.ConeGeometry(0.3, 0.7, 7), 0, 2.1, 0)]);
      break;
    case "broadleaf":
      trunk.geo = at(new THREE.CylinderGeometry(0.1, 0.15, 1.0, 5), 0, 0.5, 0);
      crown.geo = merge([at(new THREE.IcosahedronGeometry(0.7, 0), 0, 1.4, 0), at(new THREE.IcosahedronGeometry(0.45, 0), 0.35, 1.2, 0.2)]);
      break;
    case "cactus":
      trunk.geo = at(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 4), 0, 0, 0);
      crown.geo = merge([
        at(new THREE.CylinderGeometry(0.22, 0.24, 1.6, 7), 0, 0.8, 0),
        at(new THREE.CylinderGeometry(0.13, 0.13, 0.6, 6), 0.35, 0.9, 0, 0, Math.PI / 2),
        at(new THREE.CylinderGeometry(0.13, 0.13, 0.5, 6), 0.55, 1.15, 0),
        at(new THREE.CylinderGeometry(0.12, 0.12, 0.4, 6), -0.3, 1.1, 0, 0, Math.PI / 2),
      ]);
      break;
    case "palm": {
      trunk.geo = merge([at(new THREE.CylinderGeometry(0.1, 0.14, 1.2, 5), 0.05, 0.6, 0, 0, -0.08), at(new THREE.CylinderGeometry(0.08, 0.1, 1.0, 5), 0.18, 1.6, 0, 0, -0.18)]);
      const leaves = [];
      for (let i = 0; i < 6; i++) {
        const l = new THREE.BoxGeometry(1.2, 0.04, 0.3);
        l.translate(0.6, 0, 0);
        l.rotateZ(-0.35);
        l.rotateY((i / 6) * Math.PI * 2);
        l.translate(0.25, 2.1, 0);
        leaves.push(l);
      }
      crown.geo = merge(leaves);
      break;
    }
    case "mushroom":
      trunk.geo = at(new THREE.CylinderGeometry(0.12, 0.16, 0.9, 7), 0, 0.45, 0);
      trunk.mat = std("#efe6d6");
      crown.geo = at(new THREE.SphereGeometry(0.6, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.85, 0);
      break;
    case "crystal":
      trunk.geo = at(new THREE.OctahedronGeometry(0.2, 0), 0.3, 0.2, 0);
      trunk.mat = std(pal.foliage, { emissive: pal.foliage, emissiveIntensity: 0.4 });
      crown.geo = merge([at(new THREE.OctahedronGeometry(0.4, 0).scale(1, 2.6, 1), 0, 1.0, 0), at(new THREE.OctahedronGeometry(0.25, 0).scale(1, 2.2, 1), -0.35, 0.6, 0.1, 0, 0.4)]);
      crown.mat = std(pal.foliage, { emissive: pal.foliage, emissiveIntensity: 0.35, roughness: 0.3, metalness: 0.2 });
      break;
  }
  return [trunk, crown];
}
