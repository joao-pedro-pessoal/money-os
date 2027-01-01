// Penny, the Money OS mascot: a gold coin with a face, a green sprout and the app's M on its back.
//
// Everything is geometry built here, no model file. `draw(state)` renders one moment on a
// transparent canvas; render.cjs asks for each frame. One unit is the radius of the coin.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// What the canvas shows, in units. The origin is where Penny touches the ground, or its seat.
export const VIEW = { left: -2.1, right: 2.1, bottom: -1.0, top: 3.8 };
const EYES = '#ffe7b0';

// ---------- materials and light ----------
const gold = new THREE.MeshPhysicalMaterial({ color: 0xf0c268, metalness: 1, roughness: 0.27, clearcoat: 0.5, clearcoatRoughness: 0.2 });
const paleGold = new THREE.MeshPhysicalMaterial({ color: 0xffe0a0, metalness: 1, roughness: 0.2, clearcoat: 0.5 });
const dark = new THREE.MeshPhysicalMaterial({ color: 0x1b1917, metalness: 0.1, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.16 });
const leaf = new THREE.MeshPhysicalMaterial({ color: 0x24b87c, roughness: 0.4, clearcoat: 0.7, clearcoatRoughness: 0.25, side: THREE.DoubleSide });
const leather = new THREE.MeshPhysicalMaterial({ color: 0x8c4f2b, roughness: 0.5, clearcoat: 0.4 });
const lens = new THREE.MeshPhysicalMaterial({ color: 0xcfe8ff, roughness: 0.05, transparent: true, opacity: 0.12, clearcoat: 1 });

function studio(renderer) {
  // A dark room with soft boxes: polished metal is only as good as what it reflects.
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x15120f);
  const box = (x, y, z, w, h, color, power) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  box(-5, 5, 6, 6, 5, 0xfff1d8, 7);
  box(7, 1.5, 2, 2.2, 8, 0xffd9a0, 8);
  box(-8, 0, -2, 2.5, 8, 0xdfe8ff, 6);
  box(0, 9, -2, 8, 4, 0xffffff, 6);
  box(3, -7, 4, 7, 3, 0xffb765, 1.2);
  box(1, 2, 10, 10, 5, 0xffe9c4, 1.1);
  const made = new THREE.PMREMGenerator(renderer).fromScene(room, 0.02);
  return made.texture;
}

// ---------- parts ----------
function coinGeometry() {
  // The outline from the back of the coin to its front, turned around the axis, with a reeded edge.
  const outline = [[0, -0.2], [0.76, -0.2], [0.79, -0.25], [0.83, -0.275], [0.91, -0.275], [0.96, -0.25], [0.99, -0.2], [1, -0.15],
    [1, 0.15], [0.99, 0.2], [0.96, 0.25], [0.91, 0.275], [0.85, 0.275], [0.81, 0.25], [0.79, 0.19], [0.78, 0.1], [0, 0.1]];
  const g = new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), 576);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
    if (r > 0.985 && Math.abs(p.getY(i)) < 0.19) {
      const s = 1 - 0.028 * (0.5 + 0.5 * Math.cos(Math.atan2(z, x) * 96));
      p.setX(i, x * s);
      p.setZ(i, z * s);
    }
  }
  g.computeVertexNormals();
  g.rotateX(Math.PI / 2);
  return g;
}

function letterM(size, depth) {
  // The M of public/icons/icon-512.png.
  const points = [[129, 151], [198, 151], [256, 301], [312, 151], [378, 151], [378, 161], [352, 170], [350, 180], [350, 318], [354, 334], [378, 342], [378, 352],
    [288, 352], [288, 342], [314, 336], [320, 322], [320, 178], [249, 349], [241, 349], [175, 174], [175, 306], [181, 332], [210, 342], [210, 352], [128, 352],
    [128, 342], [154, 332], [162, 306], [162, 190], [154, 168], [129, 161]];
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2((x - 253) / 250 * size, (251 - y) / 250 * size)));
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: size * 0.012, bevelThickness: size * 0.02, bevelSegments: 3 });
}

function leafGeometry() {
  const n = 14, points = [], index = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, half = 0.17 * Math.sin(Math.PI * u ** 0.8) ** 0.8;
    for (let j = -4; j <= 4; j++) {
      const v = j / 4;
      points.push(u * 0.56, half * v, 0.16 * Math.sin(u * 2.6) - 0.05 * (1 - v * v) * Math.sin(Math.PI * u));
    }
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < 8; j++) {
    const a = i * 9 + j;
    index.push(a, a + 9, a + 1, a + 1, a + 9, a + 10);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

const mesh = (geometry, material, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  return m;
};

function coinHead() {
  const head = new THREE.Group();
  head.add(mesh(coinGeometry(), gold));
  const canvas = Object.assign(document.createElement('canvas'), { width: 768, height: 768 });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  // A shallow dome of black glass: it catches a light, so the face is an object and not a hole.
  const dome = new THREE.BufferGeometry();
  const rings = [];
  for (let r = 0; r <= 12; r++) for (let a = 0; a <= 96; a++) {
    const q = r / 12, th = a / 96 * Math.PI * 2;
    rings.push(q * 0.795 * Math.cos(th), q * 0.795 * Math.sin(th), 0.3 - 0.13 * q * q);
  }
  const index = [], uv = [];
  for (let i = 0; i < rings.length; i += 3) uv.push(rings[i] / 1.6 + 0.5, rings[i + 1] / 1.6 + 0.5);
  for (let r = 0; r < 12; r++) for (let a = 0; a < 96; a++) {
    const i = r * 97 + a;
    index.push(i, i + 97, i + 1, i + 1, i + 97, i + 98);
  }
  dome.setAttribute('position', new THREE.Float32BufferAttribute(rings, 3));
  dome.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  dome.setIndex(index);
  dome.computeVertexNormals();
  const face = new THREE.MeshPhysicalMaterial({ color: 0x0b0a09, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.28, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 1.15 });
  head.add(mesh(dome, face));
  const m = mesh(letterM(0.95, 0.05), paleGold, 0, 0, -0.2);
  m.rotation.y = Math.PI;
  head.add(m);
  head.userData = { canvas, texture };
  return head;
}

// ---------- the face ----------
const FACES = {
  smile: { eyes: 'open', mouth: 'smile' },
  happy: { eyes: 'happy', mouth: 'grin' },
  calm: { eyes: 'happy', mouth: 'smile' },
  wink: { eyes: 'wink', mouth: 'grin' },
  wow: { eyes: 'wide', mouth: 'o' },
  worried: { eyes: 'sad', mouth: 'frown' },
  shy: { eyes: 'closed', mouth: 'smile' },
  plain: { eyes: 'open', mouth: null },
};

function drawFace(head, name, look, lid, talk) {
  const { canvas, texture } = head.userData, c = canvas.getContext('2d'), { eyes, mouth } = FACES[name];
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#000';
  c.fillRect(0, 0, 768, 768);
  c.translate(384 + look[0] * 62, 384 - look[1] * 52);
  c.fillStyle = c.strokeStyle = EYES;
  c.lineCap = c.lineJoin = 'round';
  c.shadowColor = '#ffb545';
  c.shadowBlur = 34;
  for (const side of [-1, 1]) {
    const kind = eyes === 'wink' ? (side < 0 ? 'open' : 'happy') : eyes;
    c.save();
    c.translate(side * 150, -34);
    c.scale(1.24, 1.24);
    if (kind === 'happy' || kind === 'closed') {
      c.lineWidth = 32;
      c.beginPath();
      if (kind === 'happy') c.arc(0, 34, 58, Math.PI * 1.12, Math.PI * 1.88);
      else c.arc(0, -40, 62, Math.PI * 0.2, Math.PI * 0.8);
      c.stroke();
    } else {
      const w = kind === 'wide' ? 104 : 88, h = (kind === 'wide' ? 176 : 160) * Math.max(0.08, 1 - lid);
      c.beginPath();
      c.roundRect(-w / 2, -h / 2, w, h, Math.min(w, h) / 2);
      c.fill();
      c.shadowBlur = 0;
      if (kind === 'sad') {         // a lid that falls to the outside
        c.fillStyle = '#000';
        c.beginPath();
        c.moveTo(-side * 90, -128); c.lineTo(side * 90, -128); c.lineTo(side * 90, -8); c.lineTo(-side * 90, -92);
        c.fill();
      } else if (lid < 0.3) {       // a cut of light keeps the eye alive
        c.fillStyle = '#fffdf5';
        c.beginPath();
        c.ellipse(-14, -h * 0.24, 15, 19, 0, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.restore();
  }
  c.lineWidth = 24;
  c.translate(0, 130);
  c.scale(1.15, 1.15);
  c.beginPath();
  if (talk && talk[0] > 0.04) {     // speaking: [how open, how wide]
    const w = 34 + 52 * talk[1], h = 14 + 84 * talk[0];
    c.moveTo(-w, -14); c.quadraticCurveTo(0, -14 - h * 0.12, w, -14); c.bezierCurveTo(w * 1.05, h * 0.85, w * 0.5, h, 0, h); c.bezierCurveTo(-w * 0.5, h, -w * 1.05, h * 0.85, -w, -14);
    c.fill();
    c.lineWidth = 12;
    c.stroke();
  } else if (mouth === 'smile') { c.arc(0, -46, 66, Math.PI * 0.2, Math.PI * 0.8); c.stroke(); }
  else if (mouth === 'grin') { c.moveTo(-74, -22); c.quadraticCurveTo(0, -6, 74, -22); c.quadraticCurveTo(58, 72, 0, 72); c.quadraticCurveTo(-58, 72, -74, -22); c.fill(); }
  else if (mouth === 'o') { c.ellipse(0, 26, 30, 40, 0, 0, Math.PI * 2); c.fill(); }
  else if (mouth === 'frown') { c.arc(0, 66, 54, Math.PI * 1.22, Math.PI * 1.78); c.stroke(); }
  texture.needsUpdate = true;
}

// ---------- poses ----------
// Hands and feet are places (x, y, z); arms and legs are drawn to reach them. `l` is on the left of the picture.
const STAND = { hip: 0, lh: [-0.8, 0.62, 0.2], rh: [0.8, 0.62, 0.2], lf: [-0.27, 0.13, 0.05], rf: [0.27, 0.13, 0.05], turn: 0, nod: 0, tilt: 0, look: [0, 0] };
const SEAT = { ...STAND, hip: -0.5, lh: [-0.66, 0.1, 0.12], rh: [0.66, 0.1, 0.12], lf: [-0.29, -0.42, 0.6], rf: [0.29, -0.42, 0.6] };
export const POSES = {
  stand: STAND,
  tuck: { ...STAND, lh: [-0.62, 0.72, 0.42], rh: [0.62, 0.72, 0.42], lf: [-0.24, 0.3, 0.16], rf: [0.24, 0.3, 0.16] },
  wave: { ...STAND, rh: [1.5, 2.2, 0.25], tilt: -0.1, move: 'wave' },
  cheer: { ...STAND, lh: [-1.36, 2.4, 0.2], rh: [1.36, 2.4, 0.2], move: 'bounce' },
  gasp: { ...STAND, lh: [-0.86, 1.5, 0.5], rh: [0.86, 1.5, 0.5], nod: -0.1 },
  worry: { ...STAND, lh: [-0.26, 0.92, 0.62], rh: [0.26, 0.92, 0.62], nod: 0.1 },
  search: { ...STAND, rh: [1.0, 1.05, 0.62], turn: 0.3, nod: 0.12, look: [0.4, -0.5], prop: 'glass' },
  travel: { ...STAND, lh: [-1.36, 2.3, 0.2], rh: [1.02, 0.78, 0.2], turn: 0.18, prop: 'case', move: 'bounce' },
  present: { ...STAND, rh: [1.5, 1.35, 0.35], turn: 0.25, tilt: -0.06 },
  lost: { ...STAND, lh: [-0.62, 0.62, 0.42], rh: [0.98, 1.0, 0.45], turn: 0.5, nod: 0.16, look: [0.7, -0.5] },
  run: { ...STAND, lh: [-0.62, 0.8, 0.2], rh: [0.62, 0.8, 0.2], turn: 1.05, nod: 0.16, look: [0.3, 0], move: 'run', free: true },
  push: { ...STAND, lh: [-0.4, 1.0, 0.95], rh: [0.4, 1.0, 0.95], turn: -1.0, nod: 0.12, move: 'run' },
  sit: { ...SEAT, move: 'legs' },
  sitWave: { ...SEAT, rh: [1.42, 1.7, 0.25], tilt: -0.08, move: 'wave' },
  sitPoint: { ...SEAT, rh: [0.98, -0.3, 0.6], tilt: -0.13, nod: 0.22, look: [0.5, -0.8], move: 'legs' },
  sitCheer: { ...SEAT, lh: [-1.34, 1.9, 0.2], rh: [1.34, 1.9, 0.2], move: 'legs' },
  hide: { ...SEAT, lh: [-0.29, 1.5, 0.64], rh: [0.29, 1.5, 0.64], nod: 0.06, move: 'legs' },
  peek: { ...SEAT, lh: [-0.29, 1.5, 0.64], rh: [0.66, 1.02, 0.66], tilt: -0.1, move: 'legs' },
};

// ---------- the scene ----------
export function makePenny() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  const add = (color, power, ...at) => { const l = new THREE.DirectionalLight(color, power); l.position.set(...at); scene.add(l); };
  add(0xfff0d6, 1.4, -3, 5, 6);
  add(0xffbf70, 3.2, 5, 2, -3);      // warm and cool edges: they lift the dark limbs off a black background
  add(0xcfdcff, 2.2, -5, 2, -3);

  // A long lens, shifted so the origin always falls on the same pixel.
  const far = 16, camera = new THREE.PerspectiveCamera();
  const near = 1, k = near / far;
  camera.projectionMatrix.makePerspective(VIEW.left * k, VIEW.right * k, VIEW.top * k, VIEW.bottom * k, near, 40);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.position.set(0, 0, far);

  const penny = new THREE.Group(), torso = new THREE.Group(), neck = new THREE.Group(), head = coinHead();
  scene.add(penny);
  penny.add(torso);
  const body = mesh(new THREE.SphereGeometry(0.46, 48, 32), dark, 0, 0.84, 0);
  body.scale.set(1, 1.02, 0.82);
  torso.add(body);
  torso.add(mesh(letterM(0.3, 0.03), paleGold, 0, 0.8, 0.355));
  neck.position.set(0, 1.12, 0);
  head.position.set(0, 0.86, 0.02);
  neck.add(head);
  torso.add(neck);

  const sprout = new THREE.Group();
  sprout.position.set(0, 0.95, 0);
  const stem = new THREE.CatmullRomCurve3([[0, 0, 0], [0.02, 0.14, 0], [0, 0.27, 0]].map((p) => new THREE.Vector3(...p)));
  sprout.add(mesh(new THREE.TubeGeometry(stem, 12, 0.04, 12), leaf));
  const leaves = [-1, 1].map((side) => {
    const l = mesh(leafGeometry(), leaf, 0, 0.25, 0);
    l.scale.setScalar(side < 0 ? 0.9 : 1.1);
    sprout.add(l);
    return l;
  });
  head.add(sprout);

  const limb = () => { const m = new THREE.Mesh(new THREE.BufferGeometry(), dark); penny.add(m); return m; };
  const arms = [limb(), limb()], legs = [limb(), limb()];
  const hands = [-1, 1].map((side) => {
    const h = new THREE.Group();
    h.add(mesh(new THREE.SphereGeometry(0.225, 32, 24), gold));
    const thumb = mesh(new THREE.CapsuleGeometry(0.085, 0.08, 8, 20), gold, -side * 0.15, 0.1, 0.07);
    thumb.rotation.z = side * 0.75;
    h.add(thumb);
    penny.add(h);
    return h;
  });
  const feet = [0, 1].map(() => {
    const f = new THREE.Group(), shoe = mesh(new THREE.SphereGeometry(0.21, 32, 24), gold, 0, 0, 0.06);
    shoe.scale.set(1, 0.68, 1.35);
    f.add(shoe);
    penny.add(f);
    return f;
  });

  const glass = new THREE.Group();
  glass.add(mesh(new THREE.TorusGeometry(0.34, 0.05, 16, 48), paleGold, 0, 0.66, 0), mesh(new THREE.CircleGeometry(0.33, 48), lens, 0, 0.66, 0), mesh(new THREE.CapsuleGeometry(0.055, 0.3, 6, 16), dark, 0, 0.12, 0));
  glass.scale.setScalar(1.4);
  const suitcase = new THREE.Group();
  suitcase.add(mesh(new RoundedBoxGeometry(0.86, 0.58, 0.3, 5, 0.09), leather, 0, -0.42, 0));
  for (const x of [-0.24, 0.24]) suitcase.add(mesh(new RoundedBoxGeometry(0.08, 0.6, 0.32, 3, 0.03), paleGold, x, -0.42, 0));
  const handle = mesh(new THREE.TorusGeometry(0.13, 0.035, 12, 24, Math.PI), dark, 0, -0.13, 0);
  suitcase.add(handle);
  hands[1].add(glass, suitcase);

  // A friend is the same coin, with eyes and nothing else.
  const friend = coinHead();
  friend.position.y = 1;
  scene.add(friend);

  const reach = (m, from, to, bend, thick) => {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), mid = a.clone().lerp(b, 0.5).add(new THREE.Vector3(...bend));
    m.geometry.dispose();
    m.geometry = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 20, thick, 14);
  };

  let size = 0;
  const resize = (height) => {
    if (height !== size) renderer.setSize(Math.round(height * (VIEW.right - VIEW.left) / (VIEW.top - VIEW.bottom)), height);
    size = height;
  };

  /** state: height (px), pose, before (poses), mix, face, look, lid, spin, t (for what never stops), kick (seconds since the last landing) */
  function draw(s) {
    resize(s.height ?? 960);
    penny.visible = !s.friend;
    friend.visible = !!s.friend;
    if (s.friend) {
      drawFace(friend, s.face ?? 'plain', [0, 0], s.lid ?? 0);
      friend.rotation.y = s.spin;
      renderer.render(scene, camera);
      return renderer.domElement;
    }
    const to = POSES[s.pose], from = POSES[s.before ?? s.pose], m = s.mix ?? 1, t = s.t;
    const num = (k) => from[k] + (to[k] - from[k]) * m, vec = (k) => from[k].map((v, i) => v + (to[k][i] - v) * m);
    const kick = s.kick ?? 9, jolt = Math.exp(-6 * kick) * Math.sin(17 * kick);
    const p = { hip: num('hip'), lh: vec('lh'), rh: vec('rh'), lf: vec('lf'), rf: vec('rf'), turn: num('turn') + (s.turn ?? 0), nod: num('nod'), tilt: num('tilt') + (s.tilt ?? 0) };
    const on = (name) => (to.move === name ? Math.min(1, m) : 0);
    const breath = Math.sin(t * 4.2);
    p.rh[0] += on('wave') * 0.3 * Math.sin(t * 13);
    p.rh[1] -= on('wave') * 0.09 * Math.abs(Math.sin(t * 13));
    const hop = on('bounce') * Math.abs(Math.sin(t * 7.5));
    const run = on('run'), step = Math.sin(t * 22);
    p.lf[2] += run * 0.42 * step; p.lf[1] += run * 0.2 * Math.max(0, Math.cos(t * 22));
    p.rf[2] -= run * 0.42 * step; p.rf[1] += run * 0.2 * Math.max(0, -Math.cos(t * 22));
    if (to.free) { p.lh[2] -= run * 0.5 * step; p.rh[2] += run * 0.5 * step; }
    const swing = on('legs');
    p.lf[2] += swing * 0.12 * Math.sin(t * 6); p.lf[1] += swing * 0.07 * Math.sin(t * 6);
    p.rf[2] -= swing * 0.12 * Math.sin(t * 6); p.rf[1] -= swing * 0.07 * Math.sin(t * 6);

    const squash = 1 - 0.2 * jolt + 0.012 * breath;
    penny.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    penny.position.y = hop * 0.22 + run * 0.1 * Math.abs(step);
    penny.rotation.set(0, p.turn + (s.spin ?? 0), 0);
    torso.position.y = p.hip;
    neck.rotation.set(p.nod + 0.02 * breath - 0.07 * (s.talk?.[0] ?? 0), 0.05 * Math.sin(t * 1.7), p.tilt + 0.03 * Math.sin(t * 2.3) + 0.1 * jolt);
    sprout.rotation.z = 0.08 * Math.sin(t * 3.1) - 0.5 * jolt;
    leaves[0].rotation.set(0, Math.PI + 0.25, -0.62 - 0.4 * jolt);
    leaves[1].rotation.set(0, -0.25, 0.5 + 0.4 * jolt);
    drawFace(head, s.face, s.look ?? to.look, s.lid ?? 0, s.talk);

    const shoulder = 1.02 + p.hip, seat = 0.6 + p.hip;
    for (const [i, side, hand, foot] of [[0, -1, p.lh, p.lf], [1, 1, p.rh, p.rf]]) {
      const inFront = Math.abs(hand[0]) < 0.5;
      reach(arms[i], [side * 0.36, shoulder, 0.02], hand, inFront ? [side * 0.5, -0.12, 0.25] : [side * 0.16, -0.16, 0], 0.085);
      hands[i].position.set(...hand);
      reach(legs[i], [side * 0.2, seat, 0.02], [foot[0], foot[1] + 0.05, foot[2]], [side * 0.05, 0.05, 0.12], 0.1);
      feet[i].position.set(...foot);
      feet[i].rotation.set(p.hip < -0.25 ? -0.35 : 0, side * 0.25, 0);
    }
    glass.visible = to.prop === 'glass';
    glass.rotation.set(0, 0, -0.22);
    suitcase.visible = to.prop === 'case';
    suitcase.rotation.z = 0.08 * Math.sin(t * 7.5);
    renderer.render(scene, camera);
    return renderer.domElement;
  }
  return { draw };
}
