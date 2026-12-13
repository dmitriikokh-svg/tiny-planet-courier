// A low-poly bicycle and rider, built from primitives. Faces +Z, up is +Y.
import * as THREE from "../vendor/three.module.js";

const WHEEL_R = 0.34;

export function createBike() {
  const root = new THREE.Group(); // positioned on the planet
  const body = new THREE.Group(); // leans in turns
  root.add(body);

  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: 0.6, ...extra });
  const frameMat = mat("#d8452e", { metalness: 0.3, roughness: 0.4 });
  const dark = mat("#222326");
  const skin = mat("#e2a87c");
  const shirt = mat("#2f6fb0");
  const pants = mat("#2b2d33");

  const tube = (a, b, r, m) => {
    const len = a.distanceTo(b);
    const g = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), m);
    g.position.copy(a).add(b).multiplyScalar(0.5);
    g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    return g;
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // wheels
  const wheel = () => {
    const w = new THREE.Group();
    const tyre = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R, 0.05, 6, 18), dark);
    tyre.rotation.y = Math.PI / 2;
    w.add(tyre);
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.015, WHEEL_R * 2, 0.015), mat("#bfc3c8", { metalness: 0.6 }));
      s.rotation.x = (i / 3) * Math.PI;
      w.add(s);
    }
    return w;
  };
  const front = wheel();
  front.position.set(0, WHEEL_R, 0.55);
  const rear = wheel();
  rear.position.set(0, WHEEL_R, -0.55);
  body.add(front, rear);

  // frame
  const bb = V(0, 0.42, -0.08); // bottom bracket
  const seat = V(0, 0.95, -0.25);
  const head = V(0, 0.92, 0.38);
  body.add(
    tube(V(0, WHEEL_R, -0.55), bb, 0.03, frameMat),
    tube(V(0, WHEEL_R, -0.55), seat, 0.03, frameMat),
    tube(bb, seat, 0.035, frameMat),
    tube(bb, head, 0.04, frameMat),
    tube(seat.clone().add(V(0, -0.08, 0)), head, 0.035, frameMat),
    tube(head, V(0, WHEEL_R, 0.55), 0.03, dark),
    tube(V(-0.28, 1.08, 0.32), V(0.28, 1.08, 0.32), 0.025, dark), // handlebar
    tube(head, V(0, 1.08, 0.32), 0.03, dark),
  );
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.3), dark);
  saddle.position.copy(seat).add(V(0, 0.03, 0));
  body.add(saddle);

  // rack and parcel
  const rack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.4), dark);
  rack.position.set(0, 0.78, -0.62);
  const parcel = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.42), mat("#c89b5c", { roughness: 0.9 }));
  parcel.position.set(0, 0.96, -0.62);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.33, 0.06), mat("#7a4a22"));
  strap.position.copy(parcel.position);
  parcel.visible = strap.visible = false;
  body.add(rack, parcel, strap);

  // rider
  const hips = V(0, 1.05, -0.22);
  const shoulders = V(0, 1.55, 0.05);
  const torso = tube(hips, shoulders, 0.17, shirt);
  const headM = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), skin);
  headM.position.copy(shoulders).add(V(0, 0.22, 0.08));
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat("#f2c230"));
  helmet.position.copy(headM.position).add(V(0, 0.02, -0.01));
  body.add(torso, headM, helmet);
  for (const s of [-1, 1]) body.add(tube(shoulders.clone().add(V(s * 0.16, 0, 0)), V(s * 0.24, 1.1, 0.32), 0.05, shirt));

  // legs pedal around the bottom bracket
  const legs = [-1, 1].map((s) => {
    const thigh = tube(V(0, 0, 0), V(0, -0.45, 0), 0.065, pants);
    const shin = tube(V(0, 0, 0), V(0, -0.45, 0), 0.055, pants);
    const g = { s, thigh, shin };
    body.add(thigh, shin);
    return g;
  });

  root.traverse((o) => {
    if (o.isMesh) o.castShadow = true;
  });

  let crank = 0;
  const up = new THREE.Vector3(0, 1, 0);
  function pedal(dist) {
    crank += dist / 0.9;
    front.rotation.x += dist / WHEEL_R;
    rear.rotation.x += dist / WHEEL_R;
    for (const L of legs) {
      const a = crank + (L.s > 0 ? 0 : Math.PI);
      const foot = V(L.s * 0.13, bb.y + Math.cos(a) * 0.17, bb.z + Math.sin(a) * 0.17);
      const hip = hips.clone().add(V(L.s * 0.11, 0, 0));
      // two-bone leg: knee pushed forward
      const mid = hip.clone().add(foot).multiplyScalar(0.5);
      const span = hip.distanceTo(foot);
      const bend = Math.sqrt(Math.max(0, 0.45 * 0.45 - (span / 2) ** 2));
      const knee = mid.add(V(0, 0.2, 1).normalize().multiplyScalar(bend));
      place(L.thigh, hip, knee);
      place(L.shin, knee, foot);
    }
  }
  function place(mesh, a, b) {
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(up, b.clone().sub(a).normalize());
    mesh.scale.y = a.distanceTo(b) / 0.45;
  }
  pedal(0);

  return {
    root,
    body,
    pedal,
    setCargo(on) {
      parcel.visible = strap.visible = on;
    },
  };
}
