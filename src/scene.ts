import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { SKUS, skuById, type Sku } from './core/game';

export type TapHit = { type: 'product'; id: string } | { type: 'customer'; id: number };

export interface CustomerView {
  id: number;
  order: string[];
  patience: number;
  maxPatience: number;
  state: 'entering' | 'waiting' | 'leaving';
  group: THREE.Group;
  bubble: THREE.Sprite;
  slot: number;
  path: THREE.Vector3[];
  speed: number;
  expired: boolean;
  bodyColor: number;
  headPos: THREE.Vector3;
}

interface ProductNode {
  sku: Sku;
  root: THREE.Object3D;
  label: THREE.Sprite;
  labelMat: THREE.SpriteMaterial;
  mats: THREE.MeshStandardMaterial[];
  kitNode?: THREE.Object3D;
}

export interface Venue {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  customers: CustomerView[];
  kitMounted: boolean;
  resize(width: number, height: number): void;
  render(): void;
  update(dt: number): number[];
  addCustomer(id: number, order: string[], patience: number): CustomerView;
  serveCustomer(id: number): void;
  fleeCustomer(id: number): void;
  removeCustomer(id: number): void;
  clearCustomers(): void;
  customer(id: number): CustomerView | undefined;
  firstWaitingCustomer(): CustomerView | undefined;
  hitPatience(id: number, amount: number): boolean;
  setStocked(count: number): void;
  project(v: THREE.Vector3): { x: number; y: number; visible: boolean };
  productScreenPositions(): { id: string; x: number; y: number; visible: boolean }[];
}

const ROOM_W = 6;
const ROOM_D = 4;
const ROOM_H = 2.8;
const SHELF_Z = -1.78;
const SHELF_ROWS = [0.48, 1.03];
const PRODUCT_X = [-1.8, -0.9, 0, 0.9, 1.8];
const SLOT_X = [1.12, -1.12];
const SLOT_Z = 0.55;

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function labelSprite(name: string, width = 0.86): THREE.Sprite {
  const tex = canvasTexture(256, 64, (ctx) => {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(8, 12, 20, 0.82)';
    ctx.beginPath();
    ctx.roundRect(4, 8, 248, 48, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 214, 140, 0.45)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff4dc';
    ctx.font = '700 26px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let size = 26;
    while (ctx.measureText(name).width > 226 && size > 14) {
      size -= 2;
      ctx.font = `700 ${size}px system-ui, sans-serif`;
    }
    ctx.fillText(name, 128, 33);
  });
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const s = new THREE.Sprite(mat);
  s.scale.set(width, width / 4, 1);
  s.renderOrder = 5;
  return s;
}

function neonSign(lines: string[], w: number, h: number, color: string, glow: string): THREE.Mesh {
  const tex = canvasTexture(512, 128, (ctx) => {
    ctx.fillStyle = 'rgba(6, 10, 18, 0.9)';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = glow;
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, 496, 112);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.shadowColor = glow;
    ctx.shadowBlur = 18;
    if (lines.length === 1) {
      ctx.font = '800 60px system-ui, sans-serif';
      ctx.fillText(lines[0], 256, 68);
    } else {
      ctx.font = '800 48px system-ui, sans-serif';
      ctx.fillText(lines[0], 256, 46);
      ctx.font = '700 34px system-ui, sans-serif';
      ctx.fillText(lines[1], 256, 94);
    }
  });
  const mat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.6 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.name = 'neon_sign';
  return mesh;
}

function box(
  name: string,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
  opts: { rough?: number; metal?: number; emissive?: number; emissiveIntensity?: number; cast?: boolean; receive?: boolean } = {},
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.rough ?? 0.8,
    metalness: opts.metal ?? 0.05,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
  });
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.name = name;
  m.castShadow = opts.cast ?? false;
  m.receiveShadow = opts.receive ?? true;
  return m;
}

function buildProductMesh(sku: Sku): { root: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
  const root = new THREE.Group();
  root.name = `product_${sku.id}`;
  const mat = new THREE.MeshStandardMaterial({ color: sku.color, roughness: 0.62, metalness: 0.06 });
  const accent = new THREE.MeshStandardMaterial({ color: 0xf5efe0, roughness: 0.7 });
  const mats = [mat, accent];
  if (sku.shape === 'can') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.24, 16), mat);
    body.position.y = 0.12;
    body.castShadow = true;
    root.add(body);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.02, 16), accent);
    lid.position.y = 0.25;
    root.add(lid);
  } else if (sku.shape === 'bottle') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.26, 14), mat);
    body.position.y = 0.13;
    body.castShadow = true;
    root.add(body);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.08, 12), accent);
    neck.position.y = 0.3;
    root.add(neck);
  } else if (sku.shape === 'box') {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.16), mat);
    body.position.y = 0.12;
    body.castShadow = true;
    root.add(body);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.245, 0.06, 0.165), accent);
    band.position.y = 0.18;
    root.add(band);
  } else {
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.27, 0.07), mat);
    body.position.y = 0.135;
    body.castShadow = true;
    root.add(body);
    const tab = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.08), accent);
    tab.position.y = 0.28;
    root.add(tab);
  }
  root.userData.skuId = sku.id;
  return { root, mats };
}

export function createVenue(canvas: HTMLCanvasElement, onTap: (hit: TapHit | null) => void): Venue {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a1026);
  scene.fog = new THREE.Fog(0x0a1026, 7.5, 22);

  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.05, 60);
  camera.position.set(0, 1.72, 1.92);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.0, -0.7);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 2.0;
  controls.maxDistance = 2.85;
  controls.minPolarAngle = 1.15;
  controls.maxPolarAngle = 1.5;
  controls.minAzimuthAngle = -0.52;
  controls.maxAzimuthAngle = 0.52;
  controls.rotateSpeed = 0.55;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
  controls.update();

  // ---------------------------------------------------------------- lights
  scene.add(new THREE.AmbientLight(0xffd9a8, 0.42));
  scene.add(new THREE.HemisphereLight(0xffe4bd, 0x1a2238, 0.42));
  const moon = new THREE.DirectionalLight(0x7da4ff, 0.55);
  moon.position.set(3, 6, 8);
  scene.add(moon);

  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xfff3d0, emissive: 0xffb45c, emissiveIntensity: 3.2, roughness: 0.4 });
  const bulbPos: [number, number, number][] = [
    [-1.6, 2.42, -0.85],
    [0, 2.42, -0.85],
    [1.6, 2.42, -0.85],
  ];
  bulbPos.forEach((p, i) => {
    const g = new THREE.Group();
    g.name = `bulb_${i + 1}`;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 6), new THREE.MeshStandardMaterial({ color: 0x161616 }));
    cord.position.set(p[0], p[1] + 0.2, p[2]);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), bulbMat);
    bulb.position.set(p[0], p[1], p[2]);
    bulb.name = 'emissive_bulb';
    g.add(cord, bulb);
    scene.add(g);
    const light = new THREE.PointLight(0xffb45c, i === 1 ? 12 : 7.5, 8.5, 1.8);
    light.position.set(p[0], p[1] - 0.05, p[2] + 0.25);
    if (i === 1) {
      light.castShadow = true;
      light.shadow.mapSize.set(1024, 1024);
      light.shadow.bias = -0.003;
      light.shadow.camera.near = 0.15;
      light.shadow.camera.far = 9;
    }
    scene.add(light);
  });

  // ---------------------------------------------------------------- greybox room
  const greybox = new THREE.Group();
  greybox.name = 'greybox_venue';
  scene.add(greybox);

  const floor = box('floor', ROOM_W, 0.1, ROOM_D, 0, -0.05, 0, 0x8b8375, { rough: 0.85 });
  floor.receiveShadow = true;
  greybox.add(floor);
  const ceiling = box('ceiling', ROOM_W, 0.1, ROOM_D, 0, ROOM_H + 0.05, 0, 0x3a3630, { rough: 0.95 });
  greybox.add(ceiling);
  greybox.add(box('wall_back', ROOM_W, ROOM_H, 0.12, 0, ROOM_H / 2, -ROOM_D / 2 - 0.06, 0xb7ad98, { rough: 0.95 }));
  greybox.add(box('wall_left', 0.12, ROOM_H, ROOM_D, -ROOM_W / 2 - 0.06, ROOM_H / 2, 0, 0xa9a08d, { rough: 0.95 }));
  greybox.add(box('wall_right', 0.12, ROOM_H, ROOM_D, ROOM_W / 2 + 0.06, ROOM_H / 2, 0, 0xa9a08d, { rough: 0.95 }));
  // front wall with an open doorway (x -0.72..0.72), door + outside at +Z
  greybox.add(box('wall_front_l', 2.28, ROOM_H, 0.12, -1.86, ROOM_H / 2, ROOM_D / 2 + 0.06, 0xa9a08d, { rough: 0.95 }));
  greybox.add(box('wall_front_r', 2.28, ROOM_H, 0.12, 1.86, ROOM_H / 2, ROOM_D / 2 + 0.06, 0xa9a08d, { rough: 0.95 }));
  greybox.add(box('wall_front_top', 1.44, 0.62, 0.12, 0, ROOM_H - 0.31, ROOM_D / 2 + 0.06, 0xa9a08d, { rough: 0.95 }));
  const door = new THREE.Group();
  door.name = 'door';
  door.add(box('door_frame_l', 0.08, 2.18, 0.2, -0.76, 1.09, ROOM_D / 2 + 0.04, 0x3c2a1c, { rough: 0.7 }));
  door.add(box('door_frame_r', 0.08, 2.18, 0.2, 0.76, 1.09, ROOM_D / 2 + 0.04, 0x3c2a1c, { rough: 0.7 }));
  door.add(box('door_frame_top', 1.6, 0.1, 0.22, 0, 2.2, ROOM_D / 2 + 0.04, 0x3c2a1c, { rough: 0.7 }));
  greybox.add(door);

  // back shelf with 3 boards + products (rows 0.48 / 1.03)
  const shelfMat = 0x5d4630;
  SHELF_ROWS.forEach((y, i) => {
    greybox.add(box(`shelf_back_${i + 1}`, 4.72, 0.06, 0.48, 0, y - 0.03, SHELF_Z, shelfMat, { rough: 0.8, cast: true, receive: true }));
  });
  greybox.add(box('shelf_back_top', 4.72, 0.05, 0.48, 0, 1.56, SHELF_Z, shelfMat, { rough: 0.8 }));
  for (const x of [-2.34, 2.34]) greybox.add(box('shelf_back_post', 0.07, 1.62, 0.46, x, 0.81, SHELF_Z, shelfMat, { rough: 0.8 }));
  greybox.add(box('shelf_back_panel', 4.7, 1.5, 0.04, 0, 0.95, SHELF_Z - 0.22, 0x4a3826, { rough: 0.9 }));
  // two side racks (decor)
  greybox.add(box('shelf_side_1', 0.34, 1.5, 2.0, -2.74, 0.75, -0.35, 0x4f4032, { rough: 0.85 }));
  greybox.add(box('shelf_side_1_boards', 0.4, 0.04, 1.9, -2.68, 0.85, -0.35, 0x5d4630));
  greybox.add(box('shelf_side_2', 0.34, 1.5, 2.0, 2.74, 0.75, -0.35, 0x4f4032, { rough: 0.85 }));
  greybox.add(box('shelf_side_2_boards', 0.4, 0.04, 1.9, 2.68, 0.85, -0.35, 0x5d4630));
  [[-2.66, 0.3, -1.0], [-2.66, 0.3, -0.3], [-2.66, 0.3, 0.3]].forEach(([x, y, z], i) => {
    greybox.add(box(`crate_${i + 1}`, 0.28, 0.36, 0.44, x, 0.18 + (i % 2) * 0.42, z, i === 1 ? 0x8b5a3c : 0x9a7a52, { rough: 0.9 }));
  });

  // cashier counter + register on the right
  const counter = new THREE.Group();
  counter.name = 'counter';
  counter.add(box('counter_body', 1.55, 0.92, 0.72, 1.95, 0.46, 0.25, 0x5b3f2a, { rough: 0.78, cast: true }));
  counter.add(box('counter_top', 1.68, 0.06, 0.82, 1.95, 0.95, 0.25, 0x8a6646, { rough: 0.65, cast: true }));
  const register = new THREE.Group();
  register.name = 'register';
  register.add(box('register_body', 0.36, 0.24, 0.3, 1.9, 1.1, 0.22, 0x2a2f3a, { rough: 0.5, metal: 0.3 }));
  register.add(box('register_screen', 0.24, 0.14, 0.02, 1.9, 1.24, 0.06, 0x7fe3ff, { emissive: 0x3fc7f0, emissiveIntensity: 1.6, rough: 0.3 }));
  counter.add(register);
  greybox.add(counter);

  // cooler (kulkas minuman) at the front-left corner
  const cooler = new THREE.Group();
  cooler.name = 'cooler';
  cooler.add(box('cooler_body', 0.82, 1.85, 0.68, -2.45, 0.925, 1.42, 0xcfd8dc, { rough: 0.5, metal: 0.2 }));
  cooler.add(box('cooler_glass', 0.7, 1.3, 0.03, -2.45, 1.12, 1.09, 0x8fd8ff, { emissive: 0x53c7f5, emissiveIntensity: 0.85, rough: 0.15 }));
  const coolerLight = new THREE.PointLight(0x7fe0ff, 2.2, 3.2, 2);
  coolerLight.position.set(-2.35, 1.2, 1.0);
  cooler.add(coolerLight);
  greybox.add(cooler);

  // 3 stools
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    g.name = `stool_${i + 1}`;
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16), new THREE.MeshStandardMaterial({ color: 0xc2452f, roughness: 0.6 }));
    seat.position.y = 0.45;
    seat.castShadow = true;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.45, 10), new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.5, metalness: 0.4 }));
    leg.position.y = 0.225;
    g.add(seat, leg);
    g.position.set(-1.7 + i * 0.62, 0, 1.35);
    greybox.add(g);
  }

  // neon sign inside above the shelf
  const sign = neonSign(['WARUNG MADURA', 'BUKA 24 JAM'], 2.6, 0.65, '#ffd27a', '#ff7a3d');
  sign.position.set(0, 2.25, -1.985);
  greybox.add(sign);

  // outside world: dark blue night + ground + sign over the door
  const outside = new THREE.Group();
  outside.name = 'outside';
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x1c2540, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.02, 10);
  ground.receiveShadow = true;
  outside.add(ground);
  const outsideSign = neonSign(['WARUNG MADURA', '24 JAM'], 2.2, 0.55, '#8ff2ff', '#3fc7f0');
  outsideSign.position.set(0, 2.55, 2.2);
  outside.add(outsideSign);
  scene.add(outside);

  // ---------------------------------------------------------------- products
  const productNodes = new Map<string, ProductNode>();
  const tapRoots: THREE.Object3D[] = [];

  function placeGreyboxProducts(): void {
    SKUS.forEach((sku, idx) => {
      const row = Math.floor(idx / 5);
      const col = idx % 5;
      const built = buildProductMesh(sku);
      built.root.position.set(PRODUCT_X[col], SHELF_ROWS[row], SHELF_Z + 0.06);
      const label = labelSprite(sku.name);
      label.position.set(PRODUCT_X[col], SHELF_ROWS[row] + 0.4, SHELF_Z + 0.12);
      const node: ProductNode = { sku, root: built.root, label, labelMat: label.material as THREE.SpriteMaterial, mats: built.mats };
      greybox.add(built.root, label);
      productNodes.set(sku.id, node);
      tapRoots.push(built.root);
    });
  }
  placeGreyboxProducts();

  /** Try loading the asset-contract kit. Falls back silently (greybox stays) if absent. */
  async function tryMountKit(): Promise<void> {
    try {
      const head = await fetch('assets/models/warung/kit.glb', { method: 'HEAD', cache: 'no-store' });
      if (!head.ok) return;
    } catch {
      return;
    }
    try {
      const loader = new GLTFLoader();
      const draco = new DRACOLoader();
      draco.setDecoderPath('assets/draco/');
      loader.setDRACOLoader(draco);
      const gltf = await loader.loadAsync('assets/models/warung/kit.glb');
      const kit = gltf.scene;
      kit.name = 'kit_warung';
      const byName = new Map<string, THREE.Object3D>();
      kit.traverse((o) => {
        if (o.name) byName.set(o.name, o);
      });
      // Only mount a COMPLETE kit that matches the asset contract; a work-in-progress
      // or partial export keeps the greybox playable instead of breaking the room.
      const required = [
        'floor', 'ceiling', 'wall_back', 'wall_left', 'wall_right', 'door', 'counter', 'register', 'cooler', 'neon_sign',
        'shelf_back_1', 'shelf_back_2', 'shelf_back_3', 'shelf_side_1', 'shelf_side_2', 'bulb_1', 'bulb_2', 'bulb_3',
        ...SKUS.map((s) => `product_${s.id}`),
      ];
      const missing = required.filter((n) => !byName.has(n));
      if (missing.length) {
        console.info('[warung] kit.glb belum lengkap sesuai kontrak, tetap greybox:', missing.join(', '));
        return;
      }
      kit.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const mm = m as THREE.MeshStandardMaterial;
            if (mm.map) mm.map.anisotropy = 4;
          }
        }
      });
      scene.add(kit);
      greybox.visible = false;
      // kit product nodes replace matching greybox products; missing ones are re-attached from greybox
      for (const [skuId, node] of productNodes) {
        const kitProd = byName.get(`product_${skuId}`);
        if (kitProd) {
          node.kitNode = kitProd;
          const box3 = new THREE.Box3().setFromObject(kitProd);
          const center = new THREE.Vector3();
          const size = new THREE.Vector3();
          box3.getCenter(center);
          box3.getSize(size);
          node.label.position.set(center.x, box3.max.y + 0.22, center.z + 0.05);
          scene.add(node.label);
          tapRoots.push(kitProd);
          node.root.visible = false;
        } else {
          // keep the placeholder product from the greybox layout
          greybox.remove(node.root, node.label);
          node.root.visible = true;
          scene.add(node.root, node.label);
        }
      }
      // keep placeholder bulbs/labels visible only if kit didn't contain anything at all
      if (byName.size < 3) {
        greybox.visible = true;
      }
      venue.kitMounted = true;
    } catch {
      // invalid/partial GLB: keep greybox
      venue.kitMounted = false;
    }
  }

  // ---------------------------------------------------------------- customers
  const customers: CustomerView[] = [];
  const CUSTOMER_COLORS = [0x3f7fd9, 0x9a52c7, 0x2f9e6f, 0xc26a3a, 0xcc4a6a];

  function drawBubble(view: CustomerView): void {
    const tex = view.bubble.material.map as THREE.CanvasTexture | null;
    const canvas = tex?.image as HTMLCanvasElement | undefined;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(255, 250, 238, 0.97)';
    ctx.strokeStyle = '#2a2016';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(8, 8, canvas.width - 16, canvas.height - 22, 26);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8a3a1e';
    ctx.font = '800 34px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PESANAN', canvas.width / 2, 46);
    const names = view.order.map((id) => skuById(id)?.name ?? id).join(' + ');
    let size = 42;
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    while (ctx.measureText(names).width > canvas.width - 56 && size > 20) {
      size -= 2;
      ctx.font = `800 ${size}px system-ui, sans-serif`;
    }
    ctx.fillStyle = '#1d170f';
    ctx.fillText(names, canvas.width / 2, 112);
    if (tex) tex.needsUpdate = true;
  }

  function addCustomer(id: number, order: string[], patience: number): CustomerView {
    const slot = customers.filter((c) => c.state !== 'leaving').length % 2;
    const portrait = camera.aspect < 1;
    // foreground slots beside/below the shelf view so customers never cover products
    const sx = (portrait ? 0.34 : SLOT_X[0]) * (slot === 0 ? 1 : -1);
    const sz = portrait ? 0.92 : SLOT_Z;
    const group = new THREE.Group();
    group.name = `customer_${id}`;
    const color = CUSTOMER_COLORS[id % CUSTOMER_COLORS.length];
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a67c, roughness: 0.8 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.52, 4, 12), bodyMat);
    body.position.y = 0.78;
    body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), skinMat);
    head.position.y = 1.46;
    head.castShadow = true;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.225, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), new THREE.MeshStandardMaterial({ color: 0x1c1612, roughness: 0.9 }));
    hair.position.y = 1.5;
    group.add(body, head, hair);
    group.scale.setScalar(0.85);
    group.position.set(0, 0, 3.4);
    scene.add(group);

    const bubbleTex = canvasTexture(512, 156, () => {});
    const bubbleMat = new THREE.SpriteMaterial({ map: bubbleTex, transparent: true, depthWrite: false, depthTest: false });
    const bubble = new THREE.Sprite(bubbleMat);
    bubble.scale.set(1.42, 0.47, 1);
    bubble.position.set(0, 2.0, 0);
    bubble.renderOrder = 10;
    bubble.visible = false; // order bubble is rendered as responsive HTML anchored to the customer

    const view: CustomerView = {
      id,
      order,
      patience,
      maxPatience: patience,
      state: 'entering',
      group,
      bubble,
      slot,
      path: [new THREE.Vector3(0, 0, 2.6), new THREE.Vector3(0, 0, 1.5), new THREE.Vector3(sx, 0, sz)],
      speed: 1.55,
      expired: false,
      bodyColor: color,
      headPos: new THREE.Vector3(sx, 1.5, sz),
    };
    drawBubble(view);
    bubble.visible = true;
    customers.push(view);
    return view;
  }

  function leaveCustomer(id: number, fast: boolean): void {
    const view = customers.find((c) => c.id === id);
    if (!view || view.state === 'leaving') return;
    view.state = 'leaving';
    view.bubble.visible = false;
    const out = [new THREE.Vector3(0, 0, 1.9), new THREE.Vector3(0, 0, 4.0)];
    const from = view.group.position.clone();
    view.path = from.z > 1.5 ? out : [new THREE.Vector3(from.x, 0, Math.max(from.z, 0.7)), new THREE.Vector3(0, 0, 1.7), new THREE.Vector3(0, 0, 4.0)];
    view.speed = fast ? 2.6 : 1.7;
  }

  function removeCustomer(id: number): void {
    const i = customers.findIndex((c) => c.id === id);
    if (i < 0) return;
    const view = customers[i];
    scene.remove(view.group);
    const tex = view.bubble.material.map;
    tex?.dispose();
    view.bubble.material.dispose();
    view.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    });
    customers.splice(i, 1);
  }

  function update(dt: number): number[] {
    const timedOut: number[] = [];
    for (const c of [...customers]) {
      const pos = c.group.position;
      if (c.state !== 'waiting') {
        while (c.path.length) {
          const target = c.path[0];
          const dx = target.x - pos.x;
          const dz = target.z - pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.02) {
            c.path.shift();
            continue;
          }
          const step = Math.min(dist, c.speed * dt);
          pos.x += (dx / dist) * step;
          pos.z += (dz / dist) * step;
          break;
        }
        // face travel direction (or the player when waiting)
        if (c.path.length) {
          const target = c.path[0];
          const ang = Math.atan2(target.x - pos.x, target.z - pos.z);
          c.group.rotation.y += (ang - c.group.rotation.y) * Math.min(1, dt * 8);
        }
        if (!c.path.length) {
          if (c.state === 'entering') {
            c.state = 'waiting';
            c.group.rotation.y = 0; // face the camera / player (+Z)
            c.headPos.set(pos.x, 1.5, pos.z);
          } else if (c.state === 'leaving') {
            removeCustomer(c.id);
            continue;
          }
        }
      } else {
        c.patience = Math.max(0, c.patience - dt);
        if (c.patience <= 0 && !c.expired) {
          c.expired = true;
          timedOut.push(c.id);
        }
      }
    }
    return timedOut;
  }

  // ---------------------------------------------------------------- picking
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let down: { x: number; y: number; t: number; id: number } | null = null;

  function project(v: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const p = v.clone().project(camera);
    const w = renderer.domElement.clientWidth || 1;
    const h = renderer.domElement.clientHeight || 1;
    return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, visible: p.z > -1 && p.z < 1 && Math.abs(p.x) <= 1.1 && Math.abs(p.y) <= 1.15 };
  }

  function pickAt(clientX: number, clientY: number): TapHit | null {
    const rect = renderer.domElement.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    // customers first (bigger, foreground), with generous screen-space tolerance for touch
    let bestCust: { id: number; d: number } | null = null;
    for (const c of customers) {
      if (c.state === 'leaving') continue;
      const p = project(new THREE.Vector3(c.group.position.x, 0.9, c.group.position.z));
      if (!p.visible) continue;
      const d = Math.hypot(p.x - clientX, p.y - clientY);
      const tol = Math.max(58, Math.min(w, h) * 0.15);
      if (d <= tol && (!bestCust || d < bestCust.d)) bestCust = { id: c.id, d };
    }
    if (bestCust) return { type: 'customer', id: bestCust.id };

    // raycaster first
    pointer.set(((clientX - rect.left) / w) * 2 - 1, -((clientY - rect.top) / h) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects(tapRoots, true).find((i) => i.object.visible);
    if (hit) {
      let o: THREE.Object3D | null = hit.object;
      while (o) {
        const skuId = o.userData?.skuId as string | undefined;
        if (skuId) return { type: 'product', id: skuId };
        if (o.name.startsWith('product_')) {
          const id = o.name.slice(8);
          const sku = SKUS.find((s) => s.id === id);
          if (sku) return { type: 'product', id: sku.id };
        }
        o = o.parent;
      }
    }
    // screen-space fallback: nearest product within a wide touch radius
    let best: { id: string; d: number } | null = null;
    const prods = productScreenPositions();
    for (const p of prods) {
      if (!p.visible) continue;
      const d = Math.hypot(p.x - clientX, p.y - clientY);
      if (d <= Math.max(34, Math.min(w, h) * 0.08) && (!best || d < best.d)) best = { id: p.id, d };
    }
    return best ? { type: 'product', id: best.id } : null;
  }

  function productScreenPositions(): { id: string; x: number; y: number; visible: boolean }[] {
    const v = new THREE.Vector3();
    return SKUS.map((sku) => {
      const node = productNodes.get(sku.id)!;
      const target = node.kitNode ?? node.root;
      target.getWorldPosition(v);
      if (target === node.kitNode) v.y += 0.12;
      else v.y += 0.14;
      const p = project(v);
      return { id: sku.id, x: p.x, y: p.y, visible: p.visible && node.root.visible !== false };
    });
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    down = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
  });
  const endTap = (e: PointerEvent) => {
    if (!down || e.pointerId !== down.id) return;
    const d = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const dt = performance.now() - down.t;
    down = null;
    if (d > 12 || dt > 450) return;
    onTap(pickAt(e.clientX, e.clientY));
  };
  canvas.addEventListener('pointerup', endTap);
  canvas.addEventListener('pointercancel', () => {
    down = null;
  });

  // ---------------------------------------------------------------- stocked look
  function setStocked(count: number): void {
    SKUS.forEach((sku, idx) => {
      const node = productNodes.get(sku.id)!;
      const locked = idx >= count;
      for (const m of node.mats) {
        m.color.copy(new THREE.Color(sku.color));
        if (locked) m.color.multiplyScalar(0.3);
        m.emissive.setRGB(0, 0, 0);
        m.opacity = 1;
      }
      node.labelMat.opacity = locked ? 0.32 : 1;
    });
  }
  setStocked(SKUS.length);

  const venue: Venue = {
    scene,
    camera,
    renderer,
    controls,
    customers,
    kitMounted: false,
    resize(width: number, height: number) {
      const w = Math.max(1, width);
      const h = Math.max(1, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // portrait needs a much wider vertical FOV so the 5-column shelf still fits
      camera.fov = camera.aspect < 1 ? 55 + (1 - camera.aspect) * 95 : 55;
      camera.updateProjectionMatrix();
    },
    render() {
      controls.update();
      renderer.render(scene, camera);
    },
    update,
    addCustomer,
    serveCustomer(id: number) {
      leaveCustomer(id, false);
    },
    fleeCustomer(id: number) {
      leaveCustomer(id, true);
    },
    removeCustomer,
    clearCustomers() {
      for (const c of [...customers]) removeCustomer(c.id);
    },
    customer(id: number) {
      return customers.find((c) => c.id === id);
    },
    firstWaitingCustomer() {
      return customers.find((c) => c.state === 'waiting' && !c.expired);
    },
    hitPatience(id: number, amount: number) {
      const c = customers.find((x) => x.id === id);
      if (!c || c.state !== 'waiting') return false;
      c.patience = Math.max(0, c.patience - amount);
      return c.patience <= 0;
    },
    setStocked,
    project,
    productScreenPositions,
  };

  void tryMountKit();
  return venue;
}
