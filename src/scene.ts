import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { SKUS, skuById, type Sku } from './core/game';
import {
  FLEE_SPEED,
  PHASE_CLIP,
  WALK_IN_SPEED,
  WALK_OUT_SPEED,
  isOneShotPhase,
  nextCharacterPhase,
  oneShotFallbackSeconds,
  parseCustomerManifest,
  pickCharacter,
  resolveClipPlan,
  walkTimeScale,
  type CharacterClip,
  type CharacterEvent,
  type CharacterManifestEntry,
  type CharacterPhase,
} from './core/characters';
import { isEffectivelyVisible, missingKitNodes } from './core/contract';
import {
  KIT_PROP_FOOTPRINTS,
  SLOT_FALLBACKS,
  SLOT_POSITIONS,
  clipEntryPathToZ,
  clipExitPathToZ,
  entryPath,
  exitPath,
  mergeKitObstacles,
  resolveSafeSlot,
  type Point2,
  type RectObstacle,
} from './core/layout';
import { anchorRadii, pickAnchorCandidate } from './core/picking';

export type TapHit = { type: 'product'; id: string } | { type: 'customer'; id: number };

export interface CustomerRig {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  actions: Partial<Record<CharacterClip, THREE.AnimationAction>>;
  current: THREE.AnimationAction | null;
  currentClip: CharacterClip | null;
}

export interface CustomerView {
  id: number;
  order: string[];
  patience: number;
  maxPatience: number;
  /** gameplay state (patience runs only while 'waiting') */
  state: 'entering' | 'waiting' | 'leaving';
  group: THREE.Group;
  bubble: THREE.Sprite;
  slot: number;
  path: THREE.Vector3[];
  speed: number;
  expired: boolean;
  bodyColor: number;
  headPos: THREE.Vector3;
  /** animation phase (pure state machine in core/characters) */
  phase: CharacterPhase;
  /** visual height in metres (HTML order tag anchor) */
  height: number;
  /** GLB character rig; undefined when the capsule placeholder is in use */
  rig?: CustomerRig;
  /** countdown when a one-shot clip is missing (capsule placeholder / clip absent) */
  animTimer: number;
  /** customer-type walk speed multiplier (buru fast, royal slow) */
  speedMult: number;
}

interface ProductNode {
  sku: Sku;
  root: THREE.Object3D;
  label: THREE.Sprite;
  labelMat: THREE.SpriteMaterial;
  mats: THREE.MeshStandardMaterial[];
  /** original material colours (kit textures must not be tinted by the greybox palette) */
  baseColors?: THREE.Color[];
  kitNode?: THREE.Object3D;
}

export interface Venue {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  customers: CustomerView[];
  kitMounted: boolean;
  resize(width: number, height: number, portrait?: boolean): void;
  render(): void;
  update(dt: number): number[];
  /** advance character AnimationMixers (pass 0 while paused/menus) */
  animate(dt: number): void;
  addCustomer(id: number, order: string[], patience: number, opts?: { speedMult?: number }): CustomerView;
  serveCustomer(id: number): void;
  fleeCustomer(id: number): void;
  removeCustomer(id: number): void;
  clearCustomers(): void;
  customer(id: number): CustomerView | undefined;
  firstWaitingCustomer(): CustomerView | undefined;
  hitPatience(id: number, amount: number): boolean;
  setStocked(count: number): void;
  /** highlight ordered products on the shelf and mark already-picked ones */
  setOrderState(ordered: string[], taken: string[]): void;
  /** ring under the currently selected customer (null clears) */
  setSelectedCustomer(id: number | null): void;
  /** restore the current orientation preset (landscape/portrait) */
  resetCamera(): void;
  project(v: THREE.Vector3): { x: number; y: number; visible: boolean };
  productScreenPositions(): { id: string; x: number; y: number; visible: boolean }[];
}

// Layout v2 follows public/assets/models/warung/kit.glb (see docs/ASSET-CONTRACT.md).
const ROOM_W = 6.1;
const ROOM_D = 4.1;
const ROOM_H = 2.575;
const SHELF_Z = -1.8;
const SHELF_UNIT_X = [-2.15, -0.9, 0.346];
const SIDE_SHELF_X = 2.82;
const SHELF_ROWS = [0.48, 1.03];
const PRODUCT_X = [-2.52, -1.78, -1.04, -0.28, 0.46];
const DOOR_X = 2.35;
/** greybox stool positions mirror kit v2 (stool_1..3) */
const STOOL_POS: [number, number][] = [
  [0.34, 1.02],
  [-1.7, 1.32],
  [-1.15, 1.4],
];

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
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a1026);
  scene.fog = new THREE.Fog(0x0a1026, 7.5, 22);

  const camera = new THREE.PerspectiveCamera(64, 16 / 9, 0.05, 60);
  // Diagonal view from the front-left corner: sees the shelves and the customer
  // spot in front of the counter (1.7, 0.9). Portrait uses a slightly further
  // corner + wider vertical FOV so the whole shelf row and customer still fit.
  const CAM_LAND = { pos: new THREE.Vector3(-2.1, 1.85, 1.95), target: new THREE.Vector3(0.4, 0.32, -1.2), fov: 64 };
  // portrait: the 3D view is a top band (~60dvh, aspect ≈ 0.77) with a
  // front-on camera outside the open front wall (front wall/door hidden in
  // portrait). FOV 74°: all 10 anchors + both customer slots fit, ceiling ≈18%.
  const CAM_PORT = { pos: new THREE.Vector3(-0.4, 1.9, 4.0), target: new THREE.Vector3(0.2, 0.4, -0.8), fov: 74 };
  // kit/greybox front-wall nodes hidden in portrait so the outside camera can see in
  let kitFrontNodes: THREE.Object3D[] = [];
  const PORTRAIT_HIDDEN_NODES = ['wall_front', 'door', 'window_kisi', 'sign_warung'];
  /** portrait layout comes from the CSS @media (orientation: portrait) band, not the canvas aspect */
  let portraitMode = false;
  const PORTRAIT_ASPECT = 0.771; // 390 / (60dvh of 844)
  const PORTRAIT_FOV = 74;
  const PORTRAIT_CLIP_Z = 1.98;
  // temporary vectors for path clipping (no per-customer allocation churn)
  const tmpPoint2 = { x: 0, z: 0 };

  /** Clip everything in front of the room (z > 2.02): front wall, door, exterior signs. */
  const PORTRAIT_CLIP = [new THREE.Plane(new THREE.Vector3(0, 0, -1), 2.02)];

  function setPortraitFrontVisible(portrait: boolean): void {
    const visible = !portrait;
    wallFront.visible = visible;
    windowG.visible = visible;
    door.visible = visible;
    outsideSign.visible = visible;
    for (const node of kitFrontNodes) node.visible = visible;
    // the kit merges static geometry by material, so a global clipping plane is
    // what actually opens the front wall for the outside front-on portrait camera
    renderer.clippingPlanes = portrait ? PORTRAIT_CLIP : [];
  }
  let cameraPortrait: boolean | null = null;
  camera.position.copy(CAM_LAND.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(CAM_LAND.target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = 3.5;
  controls.maxDistance = 5.3;
  controls.minPolarAngle = 1.1;
  controls.maxPolarAngle = 1.5;
  controls.minAzimuthAngle = -1.05;
  controls.maxAzimuthAngle = -0.4;
  controls.rotateSpeed = 0.4;
  // One-finger drag must NOT move the camera (it fights taps and shifts anchors);
  // orbit/dolly is reserved for two fingers, and the reset button restores the preset.
  controls.touches = { ONE: undefined as unknown as THREE.TOUCH, TWO: THREE.TOUCH.DOLLY_ROTATE };

  function applyCameraPreset(portrait: boolean, force = false): void {
    if (cameraPortrait === portrait && !force) return;
    cameraPortrait = portrait;
    const preset = portrait ? CAM_PORT : CAM_LAND;
    camera.position.copy(preset.pos);
    controls.target.copy(preset.target);
    // narrow (taller than the reference 390x844 band) screens widen the vertical
    // FOV just enough to keep the same horizontal coverage; caps at 95°.
    if (portrait) {
      const factor = PORTRAIT_ASPECT / Math.min(PORTRAIT_ASPECT, camera.aspect);
      camera.fov = Math.min(95, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(PORTRAIT_FOV) / 2) * factor)));
    } else {
      camera.fov = preset.fov;
    }
    camera.updateProjectionMatrix();
    // slightly smaller product labels in portrait so the edge shelves (Kopi / Rokok) stay inside the frame
    for (const node of productNodes.values()) {
      const base = (node.label.userData.baseScaleX as number | undefined) ?? node.label.scale.x;
      node.label.userData.baseScaleX = base;
      const w = base * (portrait ? 0.82 : 1);
      node.label.scale.set(w, w / 4, 1);
    }
    if (portrait) {
      controls.minAzimuthAngle = -0.5;
      controls.maxAzimuthAngle = 0.5;
      controls.minPolarAngle = 1.2;
      controls.maxPolarAngle = 1.55;
      controls.minDistance = 3.4;
      controls.maxDistance = 5.2;
    } else {
      controls.minAzimuthAngle = -1.05;
      controls.maxAzimuthAngle = -0.4;
      controls.minPolarAngle = 1.1;
      controls.maxPolarAngle = 1.5;
      controls.minDistance = 3.5;
      controls.maxDistance = 5.3;
    }
    setPortraitFrontVisible(portrait);
    controls.update();
  }

  // ---------------------------------------------------------------- lights
  scene.add(new THREE.AmbientLight(0xffd9a8, 0.42));
  scene.add(new THREE.HemisphereLight(0xffe4bd, 0x1a2238, 0.42));
  const moon = new THREE.DirectionalLight(0x7da4ff, 0.55);
  moon.position.set(3, 6, 8);
  scene.add(moon);

  interface BulbSpec { node?: string; pos: [number, number, number]; color: string; intensity: number; range: number }
  const DEFAULT_BULBS: BulbSpec[] = [
    { node: 'bulb_1', pos: [-1.5, 2.2, -0.4], color: '#FFB86B', intensity: 1, range: 5.5 },
    { node: 'bulb_2', pos: [0.25, 2.16, -0.1], color: '#FFB86B', intensity: 1, range: 5.5 },
    { node: 'bulb_3', pos: [1.95, 2.22, 0.65], color: '#FFB86B', intensity: 1, range: 5.5 },
  ];
  const bulbHolder = new THREE.Group();
  bulbHolder.name = 'greybox_bulbs';
  scene.add(bulbHolder);
  const bulbMat = new THREE.MeshStandardMaterial({ name: 'emissive_bulb', color: 0xfff3d0, emissive: 0xffb45c, emissiveIntensity: 3.2, roughness: 0.4 });
  const pointLights: THREE.PointLight[] = [];

  function buildBulbMeshes(bulbs: BulbSpec[]): void {
    for (const old of [...bulbHolder.children]) {
      bulbHolder.remove(old);
      old.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        // bulbMat is shared across all bulbs; only per-build cord materials are disposed
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if (m !== bulbMat) m.dispose();
        }
      });
    }
    bulbs.forEach((b, i) => {
      const g = new THREE.Group();
      g.name = b.node ?? `bulb_${i + 1}`;
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.36, 6), new THREE.MeshStandardMaterial({ color: 0x161616 }));
      cord.position.set(b.pos[0], b.pos[1] + 0.2, b.pos[2]);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), bulbMat);
      bulb.position.set(b.pos[0], b.pos[1], b.pos[2]);
      g.add(cord, bulb);
      bulbHolder.add(g);
    });
  }

  /** Real-time lights: at most 2 PointLights from the strongest bulbs (1 with shadow). */
  function buildPointLights(bulbs: BulbSpec[]): void {
    for (const l of pointLights) {
      l.dispose();
      scene.remove(l);
    }
    pointLights.length = 0;
    const top = [...bulbs].sort((a, b) => b.intensity - a.intensity).slice(0, 2);
    top.forEach((b, i) => {
      const light = new THREE.PointLight(new THREE.Color(b.color), (i === 0 ? 11 : 6.5) * b.intensity, b.range, 1.8);
      light.position.set(b.pos[0], b.pos[1] - 0.05, b.pos[2] + 0.15);
      if (i === 0) {
        light.castShadow = true;
        light.shadow.mapSize.set(1024, 1024);
        light.shadow.bias = -0.003;
        light.shadow.camera.near = 0.15;
        light.shadow.camera.far = 9;
      }
      scene.add(light);
      pointLights.push(light);
    });
  }
  buildBulbMeshes(DEFAULT_BULBS);
  buildPointLights(DEFAULT_BULBS);

  /** Dispose geometries/materials/textures of a removed scene subtree. */
  function disposeObject(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.dispose();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const mat = m as THREE.Material & { map?: THREE.Texture | null };
        mat.map?.dispose();
        mat.dispose();
      }
    });
  }

  // bulb positions/colors are authored in lights.json (same layout as kit.glb)
  void fetch('assets/models/warung/lights.json')
    .then((r) => (r.ok ? r.json() : null))
    .then((json: { bulbs?: { node?: string; pos?: number[]; color?: string; intensity?: number; range?: number }[] } | null) => {
      const bulbs = json?.bulbs;
      if (!Array.isArray(bulbs) || !bulbs.length) return;
      const parsed: BulbSpec[] = bulbs
        .filter((b) => Array.isArray(b.pos) && b.pos.length === 3 && b.pos.every((n) => Number.isFinite(n)))
        .map((b) => ({
          node: typeof b.node === 'string' ? b.node : undefined,
          pos: [b.pos![0], b.pos![1], b.pos![2]] as [number, number, number],
          color: typeof b.color === 'string' ? b.color : '#FFB86B',
          intensity: Number.isFinite(b.intensity) ? b.intensity! : 1,
          range: Number.isFinite(b.range) ? b.range! : 5.5,
        }));
      if (!parsed.length) return;
      buildBulbMeshes(parsed);
      buildPointLights(parsed);
    })
    .catch((err) => console.info('[warung] lights.json tidak terbaca, pakai lampu bawaan:', err));

  // ---------------------------------------------------------------- greybox room (layout v2 = kit.glb layout)
  const greybox = new THREE.Group();
  greybox.name = 'greybox_venue';
  scene.add(greybox);

  const wallZ = ROOM_D / 2 + 0.06;
  const floor = box('floor', ROOM_W, 0.1, ROOM_D, 0, -0.05, 0, 0x8b8375, { rough: 0.85 });
  floor.receiveShadow = true;
  greybox.add(floor);
  greybox.add(box('ceiling', ROOM_W, 0.1, ROOM_D, 0, ROOM_H + 0.05, 0, 0x3a3630, { rough: 0.95 }));
  greybox.add(box('wall_back', ROOM_W, ROOM_H, 0.12, 0, ROOM_H / 2, -wallZ, 0xb7ad98, { rough: 0.95 }));
  greybox.add(box('wall_left', 0.12, ROOM_H, ROOM_D, -ROOM_W / 2 - 0.06, ROOM_H / 2, 0, 0xa9a08d, { rough: 0.95 }));
  greybox.add(box('wall_right', 0.12, ROOM_H, ROOM_D, ROOM_W / 2 + 0.06, ROOM_H / 2, 0, 0xa9a08d, { rough: 0.95 }));
  // front wall (+Z): doorway at x ≈ 2.35, lattice window at x ≈ -1.45
  const wallFront = new THREE.Group();
  wallFront.name = 'wall_front';
  const doorL = DOOR_X - 0.45;
  const doorR = DOOR_X + 0.45;
  const leftEdge = -ROOM_W / 2;
  const rightEdge = ROOM_W / 2;
  wallFront.add(box('wall_front_l', doorL - leftEdge, ROOM_H, 0.12, (leftEdge + doorL) / 2, ROOM_H / 2, wallZ, 0xa9a08d, { rough: 0.95 }));
  wallFront.add(box('wall_front_r', rightEdge - doorR, ROOM_H, 0.12, (doorR + rightEdge) / 2, ROOM_H / 2, wallZ, 0xa9a08d, { rough: 0.95 }));
  wallFront.add(box('wall_front_top', doorR - doorL, ROOM_H - 2.15, 0.12, DOOR_X, 2.15 + (ROOM_H - 2.15) / 2, wallZ, 0xa9a08d, { rough: 0.95 }));
  greybox.add(wallFront);
  const windowG = new THREE.Group();
  windowG.name = 'window_kisi';
  windowG.add(box('window_glass', 0.82, 0.72, 0.03, -1.45, 1.55, wallZ + 0.02, 0x8fb6d9, { emissive: 0x2b4d6e, emissiveIntensity: 0.5, rough: 0.2 }));
  for (let i = 0; i < 3; i++) windowG.add(box('window_bar_v', 0.03, 0.74, 0.06, -1.45 - 0.2 + i * 0.2, 1.55, wallZ + 0.05, 0x3c2a1c));
  windowG.add(box('window_bar_h', 0.84, 0.03, 0.06, -1.45, 1.55, wallZ + 0.05, 0x3c2a1c));
  greybox.add(windowG);
  const door = new THREE.Group();
  door.name = 'door';
  door.position.set(DOOR_X, 0, 2.48);
  door.add(box('door_frame_l', 0.08, 2.2, 0.2, -0.48, 1.1, 0, 0x3c2a1c, { rough: 0.7 }));
  door.add(box('door_frame_r', 0.08, 2.2, 0.2, 0.48, 1.1, 0, 0x3c2a1c, { rough: 0.7 }));
  door.add(box('door_frame_top', 1.04, 0.1, 0.22, 0, 2.2, 0, 0x3c2a1c, { rough: 0.7 }));
  greybox.add(door);

  // 3 vertical back shelf units (z ≈ -1.8) carrying the 10 products
  const shelfMat = 0x5d4630;
  SHELF_UNIT_X.forEach((ux, i) => {
    const unit = new THREE.Group();
    unit.name = `shelf_back_${i + 1}`;
    unit.position.set(ux, 0, SHELF_Z);
    unit.add(box('shelf_side_l', 0.05, 1.62, 0.38, -0.53, 0.81, 0, shelfMat, { rough: 0.8, cast: true }));
    unit.add(box('shelf_side_r', 0.05, 1.62, 0.38, 0.53, 0.81, 0, shelfMat, { rough: 0.8, cast: true }));
    unit.add(box('shelf_back_panel', 1.04, 1.5, 0.03, 0, 0.87, -0.19, 0x4a3826, { rough: 0.9 }));
    SHELF_ROWS.forEach((y, r) => unit.add(box(`shelf_board_${r + 1}`, 1.04, 0.05, 0.36, 0, y - 0.025, 0, shelfMat, { rough: 0.8, receive: true })));
    unit.add(box('shelf_top', 1.04, 0.05, 0.38, 0, 1.56, 0, shelfMat, { rough: 0.8 }));
    greybox.add(unit);
  });
  // two vertical side racks against the left wall
  [-0.75, 0.75].forEach((z, i) => {
    const unit = new THREE.Group();
    unit.name = `shelf_side_${i + 1}`;
    unit.position.set(-SIDE_SHELF_X, 0, z);
    unit.add(box('side_body', 0.3, 1.5, 0.9, 0, 0.75, 0, 0x4f4032, { rough: 0.85 }));
    for (const y of [0.4, 0.85, 1.3]) unit.add(box('side_board', 0.34, 0.04, 0.88, 0.02, y, 0, 0x5d4630));
    greybox.add(unit);
  });
  [[-2.75, 0.18, 1.35], [-2.75, 0.18, 1.75], [-2.4, 0.18, 1.8]].forEach(([x, y, z], i) => {
    greybox.add(box(`crate_${i + 1}`, 0.3, 0.36, 0.34, x, y, z, i === 1 ? 0x8b5a3c : 0x9a7a52, { rough: 0.9 }));
  });

  // cashier counter at (1.18, 0, 1.55) with register on top
  const counter = new THREE.Group();
  counter.name = 'counter';
  counter.position.set(1.18, 0, 1.55);
  counter.add(box('counter_body', 1.5, 0.9, 0.65, 0, 0.45, 0, 0x5b3f2a, { rough: 0.78, cast: true }));
  counter.add(box('counter_top', 1.62, 0.06, 0.72, 0, 0.93, 0, 0x8a6646, { rough: 0.65, cast: true }));
  const register = new THREE.Group();
  register.name = 'register';
  register.position.set(0.24, 0.96, 0.03);
  register.add(box('register_body', 0.36, 0.24, 0.3, 0, 0.12, 0, 0x2a2f3a, { rough: 0.5, metal: 0.3 }));
  register.add(box('register_screen', 0.24, 0.14, 0.02, 0, 0.26, -0.16, 0x7fe3ff, { emissive: 0x3fc7f0, emissiveIntensity: 1.6, rough: 0.3 }));
  counter.add(register);
  greybox.add(counter);

  // drinks cooler at the back-right corner (1.95, 0, -1.605)
  const cooler = new THREE.Group();
  cooler.name = 'cooler';
  cooler.position.set(1.95, 0, -1.605);
  cooler.add(box('cooler_body', 0.82, 1.85, 0.68, 0, 0.925, 0, 0xcfd8dc, { rough: 0.5, metal: 0.2 }));
  cooler.add(box('cooler_glass', 0.7, 1.3, 0.03, 0, 1.12, 0.35, 0x8fd8ff, { emissive: 0x53c7f5, emissiveIntensity: 0.85, rough: 0.15 }));
  greybox.add(cooler);

  // 3 stools near the front-left
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group();
    g.name = `stool_${i + 1}`;
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16), new THREE.MeshStandardMaterial({ color: 0xc2452f, roughness: 0.6 }));
    seat.position.y = 0.45;
    seat.castShadow = true;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.45, 10), new THREE.MeshStandardMaterial({ color: 0x30343c, roughness: 0.5, metalness: 0.4 }));
    leg.position.y = 0.225;
    g.add(seat, leg);
    g.position.set(STOOL_POS[i][0], 0, STOOL_POS[i][1]);
    greybox.add(g);
  }

  // neon sign inside above the back shelves
  const sign = neonSign(['WARUNG MADURA', 'BUKA 24 JAM'], 2.4, 0.6, '#ffd27a', '#ff7a3d');
  sign.position.set(-0.9, 2.06, -1.97);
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
  outsideSign.name = 'sign_warung';
  outsideSign.position.set(-0.35, 2.08, 2.17);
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
      built.root.position.set(PRODUCT_X[col], SHELF_ROWS[row], SHELF_Z + 0.08);
      const label = labelSprite(sku.name);
      label.position.set(PRODUCT_X[col], SHELF_ROWS[row] + 0.4, SHELF_Z + 0.14);
      const node: ProductNode = { sku, root: built.root, label, labelMat: label.material as THREE.SpriteMaterial, mats: built.mats };
      greybox.add(built.root, label);
      productNodes.set(sku.id, node);
      tapRoots.push(built.root);
    });
  }
  placeGreyboxProducts();

  /** Try loading the asset-contract kit. Falls back to the greybox (with a logged reason) if absent/partial. */
  async function tryMountKit(): Promise<void> {
    try {
      const head = await fetch('assets/models/warung/kit.glb', { method: 'HEAD', cache: 'no-store' });
      if (!head.ok) {
        console.info(`[warung] kit.glb belum tersedia (HTTP ${head.status}), pakai greybox`);
        return;
      }
    } catch (err) {
      console.info('[warung] cek kit.glb gagal, pakai greybox:', err);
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
      // Only mount a COMPLETE kit that matches contract v2; a work-in-progress or
      // partial export keeps the greybox playable instead of breaking the room.
      kitFrontNodes = PORTRAIT_HIDDEN_NODES.map((n) => byName.get(n)).filter((n): n is THREE.Object3D => !!n);
      const missing = missingKitNodes(byName.keys());
      if (missing.length) {
        console.info(`[warung] kit.glb belum lengkap sesuai kontrak v2 (${missing.length} node hilang, tetap greybox): ${missing.join(', ')}`);
        return;
      }
      let emissiveMats = 0;
      kit.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const mm = m as THREE.MeshStandardMaterial;
            if (mm.map) mm.map.anisotropy = 4;
            // emissive is detected generically: any material with emissiveIntensity > 0 stays lit
            if ((mm.emissiveIntensity ?? 0) > 0) emissiveMats += 1;
          }
        }
      });
      scene.add(kit);
      greybox.visible = false;
      scene.remove(greybox);
      if (cameraPortrait != null) {
        const p = cameraPortrait;
        cameraPortrait = null;
        applyCameraPreset(p, true);
      }
      // product labels were reparented to the scene above; everything else in
      // the greybox is unique geometry/material and can be freed now
      disposeObject(greybox);
      bulbHolder.visible = false;
      outsideSign.visible = false;
      // greybox product roots must leave the raycast list together with the greybox
      tapRoots.length = 0;
      for (const [skuId, node] of productNodes) {
        const kitProd = byName.get(`product_${skuId}`)!;
        node.kitNode = kitProd;
        const box3 = new THREE.Box3().setFromObject(kitProd);
        const center = new THREE.Vector3();
        box3.getCenter(center);
        node.label.position.set(center.x, box3.max.y + 0.22, center.z + 0.05);
        scene.add(node.label);
        tapRoots.push(kitProd);
        node.root.visible = false;
        // clone product materials so order highlights never leak across shared atlas materials
        const kitMats: THREE.MeshStandardMaterial[] = [];
        kitProd.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          const src = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const cloned = src.map((m) => (m as THREE.MeshStandardMaterial).clone());
          mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
          for (const m of cloned) kitMats.push(m as THREE.MeshStandardMaterial);
        });
        node.mats = kitMats;
        node.baseColors = kitMats.map((m) => m.color.clone());
      }
      validateSlotsAgainstKit(byName);
      venue.kitMounted = true;
      console.info(`[warung] kit.glb terpasang (${byName.size} node, ${emissiveMats} material emissive)`);
    } catch (err) {
      console.warn('[warung] kit.glb gagal dimuat, tetap greybox:', err);
      venue.kitMounted = false;
    }
  }

  // ---------------------------------------------------------------- customers
  const customers: CustomerView[] = [];
  const CUSTOMER_COLORS = [0x3f7fd9, 0x9a52c7, 0x2f9e6f, 0xc26a3a, 0xcc4a6a];
  // active waiting spots (primary layout, shifted defensively if a kit prop overlaps)
  const activeSlots: Point2[] = SLOT_POSITIONS.map((s) => ({ ...s }));

  function kitPropObstacles(byName: Map<string, THREE.Object3D>): RectObstacle[] {
    // Measure the kit props, reject empty Box3 (Empty nodes without geometry)
    // and fall back to KIT_PROP_FOOTPRINTS per prop so validation never goes
    // silent just because a node had no measurable bbox.
    const measured = new Map<string, RectObstacle>();
    for (const base of KIT_PROP_FOOTPRINTS) {
      const obj = byName.get(base.id);
      if (!obj) continue;
      const b = new THREE.Box3().setFromObject(obj);
      if (b.isEmpty()) continue;
      measured.set(base.id, { id: base.id, minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z });
    }
    return mergeKitObstacles(measured);
  }

  /** Defensive: if a kit prop bbox overlaps a waiting slot, warn + move to a free fallback spot. */
  function validateSlotsAgainstKit(byName: Map<string, THREE.Object3D>): void {
    const obstacles = kitPropObstacles(byName);
    if (!obstacles.length) return;
    for (let i = 0; i < activeSlots.length; i++) {
      const res = resolveSafeSlot(i, obstacles, activeSlots, SLOT_FALLBACKS);
      if (res.shifted) {
        const old = activeSlots[i];
        console.warn(
          `[warung] slot pelanggan ${i + 1} (${old.x}, ${old.z}) berada di dalam bbox prop kit; digeser ke slot cadangan (${res.slot.x}, ${res.slot.z})`,
        );
        activeSlots[i] = { ...res.slot };
      }
    }
  }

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

  // --- customer character GLBs (customers.json + customer_m/f.glb) ---
  interface CharacterAsset extends CharacterManifestEntry {
    template?: THREE.Group;
    clips?: THREE.AnimationClip[];
    scale?: number;
  }
  const characterAssets: CharacterAsset[] = [];
  let charactersRequested = false;

  /** Lazy/non-blocking: customers keep the capsule placeholder until the GLBs are ready. */
  function loadCustomerCharacters(): void {
    if (charactersRequested) return;
    charactersRequested = true;
    void (async () => {
      try {
        const res = await fetch('assets/models/warung/customers.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const manifest = parseCustomerManifest(await res.json());
        if (!manifest) throw new Error('manifest kosong/tidak valid');
        for (const entry of manifest.characters) characterAssets.push({ ...entry });
        const loader = new GLTFLoader();
        await Promise.all(
          characterAssets.map(async (asset) => {
            try {
              const gltf = await loader.loadAsync(`assets/models/warung/${asset.file}`);
              const root = gltf.scene;
              root.traverse((o) => {
                const mesh = o as THREE.Mesh;
                if (!mesh.isMesh) return;
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
                  const mat = m as THREE.MeshStandardMaterial;
                  if (mat.map) mat.map.anisotropy = 4;
                }
              });
              const box = new THREE.Box3().setFromObject(root);
              const measured = box.max.y - box.min.y;
              asset.template = root as THREE.Group;
              asset.clips = gltf.animations;
              // scale authored mesh to the manifest height (no-op when already in metres)
              asset.scale = measured > 0.3 && Number.isFinite(measured) ? asset.height_m / measured : 1;
              console.info(`[warung] karakter ${asset.file} siap (${asset.height_m} m, ${gltf.animations.map((a) => a.name).join('/')})`);
            } catch (err) {
              console.info(`[warung] ${asset.file} gagal dimuat, pelanggan pakai kapsul:`, err);
            }
          }),
        );
      } catch (err) {
        console.info('[warung] manifest karakter tidak terbaca, pelanggan pakai kapsul:', err);
      }
    })();
  }
  loadCustomerCharacters();

  interface LoadedCharacter {
    asset: CharacterAsset;
    template: THREE.Group;
    clips: THREE.AnimationClip[];
  }
  function loadedCharacters(): LoadedCharacter[] {
    return characterAssets
      .filter((a): a is CharacterAsset & { template: THREE.Group; clips: THREE.AnimationClip[] } => !!a.template && !!a.clips && a.clips.length > 0)
      .map((asset) => ({ asset, template: asset.template, clips: asset.clips }));
  }

  /** Entry path: in portrait start at the doorway plane so the clipped front wall never pops the customer in. */
  function customerEntryPath(slot: number): THREE.Vector3[] {
    const raw = entryPath(slot, activeSlots);
    const pts = portraitMode ? clipEntryPathToZ(raw, PORTRAIT_CLIP_Z) : raw;
    return pts.map((p) => new THREE.Vector3(p.x, 0, p.z));
  }

  /** Exit path: in portrait the walk ends at the doorway plane where the clip cuts the doorway. */
  function customerExitPath(slot: number): THREE.Vector3[] {
    const raw = exitPath(slot, activeSlots);
    const pts = portraitMode ? clipExitPathToZ(raw, PORTRAIT_CLIP_Z) : raw;
    return pts.map((p) => new THREE.Vector3(p.x, 0, p.z));
  }

  /** Pick the waiting spot not reserved by another customer still at/heading to its slot. */
  function freeSlot(): number {
    const busy = new Set<number>();
    for (const c of customers) {
      if (c.phase === 'walk_out' || c.phase === 'done') continue;
      busy.add(c.slot);
    }
    for (let i = 0; i < activeSlots.length; i++) if (!busy.has(i)) return i;
    return 0;
  }

  function playCharacterClip(view: CustomerView, clip: CharacterClip, fade = 0.18): void {
    const rig = view.rig;
    if (!rig) return;
    const next = rig.actions[clip];
    if (!next) return;
    const prev = rig.current;
    if (prev === next && !isOneShotPhase(view.phase)) return;
    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(clip === 'walk' ? walkTimeScale(view.speed) : 1);
    next.setEffectiveWeight(1);
    if (clip === 'order' || clip === 'pay') {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
    }
    if (prev && prev !== next) next.crossFadeFrom(prev, fade, false);
    else next.fadeIn(fade);
    next.play();
    rig.current = next;
    rig.currentClip = clip;
  }

  /** Apply a pure state-machine event and start the matching animation / exit path. */
  function transitionCustomer(view: CustomerView, event: CharacterEvent): void {
    const next = nextCharacterPhase(view.phase, event);
    if (next === view.phase) return;
    view.phase = next;
    if (next === 'done') return;
    const clip = PHASE_CLIP[next];
    if (view.rig && view.rig.actions[clip]) {
      playCharacterClip(view, clip, next === 'order' || next === 'pay' ? 0.16 : 0.22);
      view.animTimer = 0;
    } else if (isOneShotPhase(next)) {
      // capsule placeholder or a missing clip: hold the one-shot phase for its duration
      view.animTimer = oneShotFallbackSeconds(next === 'order' ? 'order' : 'pay');
    } else {
      view.animTimer = 0;
    }
    if (next === 'walk_out') {
      const from = view.group.position;
      view.path =
        from.z > 1.9
          ? [new THREE.Vector3(DOOR_X, 0, 4.0)]
          : customerExitPath(view.slot);
      if (view.rig?.actions.walk) view.rig.actions.walk.setEffectiveTimeScale(walkTimeScale(view.speed));
    }
  }

  function addCustomer(id: number, order: string[], patience: number, opts?: { speedMult?: number }): CustomerView {
    const slot = freeSlot();
    const speedMult = Number.isFinite(opts?.speedMult) && (opts!.speedMult as number) > 0 ? (opts!.speedMult as number) : 1;
    // waiting spots in front of the counter (contract: slot 0 = 1.7, 0, 0.9; slot 1 clear of stool_1)
    const sx = activeSlots[slot].x;
    const sz = activeSlots[slot].z;
    const group = new THREE.Group();
    group.name = `customer_${id}`;
    const color = CUSTOMER_COLORS[id % CUSTOMER_COLORS.length];

    const rigs = loadedCharacters();
    let rig: CustomerRig | undefined;
    let height = 1.46; // capsule placeholder visual height (m)
    if (rigs.length) {
      // deterministic per-id character pick (alternating m/f for the 2-entry manifest)
      const picked = rigs[pickCharacter(id, rigs.length)];
      const model = cloneSkeleton(picked.template) as THREE.Group;
      model.scale.multiplyScalar(picked.asset.scale ?? 1);
      const mixer = new THREE.AnimationMixer(model);
      const actions: Partial<Record<CharacterClip, THREE.AnimationAction>> = {};
      const plan = resolveClipPlan(picked.clips);
      for (const name of ['idle', 'walk', 'order', 'pay'] as CharacterClip[]) {
        const clip = plan[name];
        if (!clip) continue;
        const action = mixer.clipAction(clip);
        if (name === 'order' || name === 'pay') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        actions[name] = action;
      }
      rig = { root: model, mixer, actions, current: null, currentClip: null };
      height = picked.asset.height_m;
      group.add(model);
    } else {
      // capsule placeholder until the GLBs finish loading (or if loading fails)
      const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
      const skinMat = new THREE.MeshStandardMaterial({ color: 0xd9a67c, roughness: 0.8 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.52, 4, 12), bodyMat);
      body.position.y = 0.78;
      body.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), skinMat);
      head.position.y = 1.46;
      head.castShadow = true;
      const hair = new THREE.Mesh(
        new THREE.SphereGeometry(0.225, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({ color: 0x1c1612, roughness: 0.9 }),
      );
      hair.position.y = 1.5;
      group.add(body, head, hair);
      group.scale.setScalar(0.85);
    }
    const entry = customerEntryPath(slot);
    if (portraitMode && entry.length) {
      // portrait clipping hides z > 2.02: start at the doorway plane so nobody pops in
      group.position.set(entry[0].x, 0, entry[0].z);
    } else {
      group.position.set(DOOR_X, 0, 3.2); // outside, enters through the door at x ≈ 2.35
    }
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
      path: entry,
      speed: WALK_IN_SPEED * speedMult,
      speedMult,
      expired: false,
      bodyColor: color,
      headPos: new THREE.Vector3(sx, height, sz),
      phase: 'walk_in',
      height,
      rig,
      animTimer: 0,
    };
    if (rig) {
      const r = rig;
      r.mixer.addEventListener('finished', (e) => {
        if (view.phase === 'order' && e.action === r.actions.order) transitionCustomer(view, 'orderDone');
        else if (view.phase === 'pay' && e.action === r.actions.pay) transitionCustomer(view, 'payDone');
      });
      playCharacterClip(view, 'walk', 0.12);
    }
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
    // served: play the pay one-shot first, then walk out on payDone; fleeing skips pay
    view.speed = (fast ? FLEE_SPEED : WALK_OUT_SPEED) * (view.speedMult || 1);
    transitionCustomer(view, fast ? 'fled' : 'served');
  }

  function removeCustomer(id: number): void {
    const i = customers.findIndex((c) => c.id === id);
    if (i < 0) return;
    const view = customers[i];
    scene.remove(view.group);
    const tex = view.bubble.material.map;
    tex?.dispose();
    view.bubble.material.dispose();
    if (view.rig) {
      // skeleton clones share geometry/materials with the loaded template: do not dispose them
      view.rig.mixer.stopAllAction();
      view.rig.mixer.uncacheRoot(view.rig.root);
    } else {
      view.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        }
      });
    }
    customers.splice(i, 1);
  }

  function update(dt: number): number[] {
    const timedOut: number[] = [];
    for (const c of [...customers]) {
      const pos = c.group.position;
      if (c.phase === 'walk_in' || c.phase === 'walk_out') {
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
        } else if (c.phase === 'walk_in') {
          c.state = 'waiting'; // patience starts once the customer is at the counter slot
          c.group.rotation.y = 0; // face the camera / player (+Z)
          c.headPos.set(pos.x, c.height, pos.z);
          transitionCustomer(c, 'arrived');
        } else {
          transitionCustomer(c, 'exited');
          // transitionCustomer mutates the phase to 'done'
          if ((c.phase as CharacterPhase) === 'done') removeCustomer(c.id);
          continue;
        }
      } else if (c.animTimer > 0) {
        // capsule placeholder / missing one-shot clip: timed transition
        c.animTimer = Math.max(0, c.animTimer - dt);
        if (c.animTimer === 0) transitionCustomer(c, c.phase === 'order' ? 'orderDone' : 'payDone');
      }

      if (c.state === 'waiting') {
        c.patience = Math.max(0, c.patience - dt);
        if (c.patience <= 0 && !c.expired) {
          c.expired = true;
          timedOut.push(c.id);
        }
      }
    }
    return timedOut;
  }

  /** Advance all character AnimationMixers by dt (main passes 0 while paused/menus are open). */
  function animate(dt: number): void {
    lookTime += dt;
    // order highlight pulse on the shelf
    for (const sku of SKUS) {
      const node = productNodes.get(sku.id)!;
      if (!orderedIds.includes(sku.id)) continue;
      const want = orderedIds.filter((id) => id === sku.id).length;
      const have = takenIds.filter((id) => id === sku.id).length;
      const remaining = have < want;
      const pulse = 0.5 + 0.28 * Math.sin(lookTime * 6);
      for (const m of node.mats) {
        if (m.emissive.getHex() === 0 && m.emissiveIntensity === 0) continue;
        m.emissiveIntensity = remaining ? pulse : 0.32;
      }
    }
    const sel = selectedCustomerId != null ? customers.find((c) => c.id === selectedCustomerId && c.state === 'waiting') : undefined;
    if (sel) {
      selectRing.visible = true;
      selectRing.position.x = sel.group.position.x;
      selectRing.position.z = sel.group.position.z;
      const pulse = 1 + 0.08 * Math.sin(lookTime * 5);
      selectRing.scale.set(pulse, pulse, pulse);
      (selectRing.material as THREE.MeshBasicMaterial).opacity = 0.65 + 0.25 * Math.sin(lookTime * 5);
    } else {
      selectRing.visible = false;
    }
    for (const c of customers) {
      const rig = c.rig;
      if (!rig) continue;
      if (c.phase === 'walk_in' || c.phase === 'walk_out') {
        const walk = rig.actions.walk;
        if (walk) walk.setEffectiveTimeScale(walkTimeScale(c.speed));
      }
      rig.mixer.update(dt);
    }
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
    // customers first (bigger, foreground): tapping one selects the serve target
    let bestCust: { id: number; d: number } | null = null;
    for (const c of customers) {
      if (c.state === 'leaving') continue;
      const p = project(new THREE.Vector3(c.group.position.x, 0.9, c.group.position.z));
      if (!p.visible) continue;
      const d = Math.hypot(p.x - clientX, p.y - clientY);
      const tol = Math.max(46, Math.min(w, h) * 0.125);
      if (d <= tol && (!bestCust || d < bestCust.d)) bestCust = { id: c.id, d };
    }
    if (bestCust) return { type: 'customer', id: bestCust.id };

    const skuFromObject = (obj: THREE.Object3D | null): string | null => {
      let o: THREE.Object3D | null = obj;
      while (o) {
        const skuId = o.userData?.skuId as string | undefined;
        if (skuId) return skuId;
        if (o.name.startsWith('product_')) {
          const id = o.name.slice(8);
          if (SKUS.some((s) => s.id === id)) return id;
        }
        o = o.parent;
      }
      return null;
    };
    const stockedIds = SKUS.slice(0, stockedCount).map((s) => s.id);
    const stockedSet = new Set(stockedIds);

    // (a) direct raycast on the product mesh under the finger (visible + stocked only)
    pointer.set(((clientX - rect.left) / w) * 2 - 1, -((clientY - rect.top) / h) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(tapRoots, true).filter((i) => isEffectivelyVisible(i.object));
    let lockedHit = false;
    for (const hit of hits) {
      const sku = skuFromObject(hit.object);
      if (sku && stockedSet.has(sku)) return { type: 'product', id: sku };
      if (sku) {
        // locked product mesh under the finger: never silently pick a neighbour instead
        lockedHit = true;
        break;
      }
    }
    if (lockedHit) return null;

    // (b) ordered products win within a generous radius, (c) then any stocked anchor
    const { orderedRadius, anchorRadius } = anchorRadii(w, h);
    const pick = pickAnchorCandidate(productScreenPositions(), clientX, clientY, {
      stocked: stockedIds,
      ordered: orderedIds,
      orderedRadius,
      anchorRadius,
    });
    return pick ? { type: 'product', id: pick.id } : null;
  }

  function productScreenPositions(): { id: string; x: number; y: number; visible: boolean }[] {
    const v = new THREE.Vector3();
    return SKUS.map((sku) => {
      const node = productNodes.get(sku.id)!;
      // anchor = projected screen position of the visible product label
      node.label.getWorldPosition(v);
      const p = project(v);
      return { id: sku.id, x: p.x, y: p.y, visible: p.visible && node.label.visible };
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

  // ---------------------------------------------------------------- stocked look + order highlight
  let stockedCount = SKUS.length;
  let orderedIds: string[] = [];
  let takenIds: string[] = [];
  const tmpColor = new THREE.Color();
  function applyProductLook(): void {
    SKUS.forEach((sku, idx) => {
      const node = productNodes.get(sku.id)!;
      const locked = idx >= stockedCount;
      const wantCount = orderedIds.filter((id) => id === sku.id).length;
      const haveCount = takenIds.filter((id) => id === sku.id).length;
      const ordered = !locked && wantCount > 0;
      const remaining = ordered && haveCount < wantCount;
      for (let i = 0; i < node.mats.length; i++) {
        const m = node.mats[i];
        if (node.baseColors) m.color.copy(node.baseColors[i] ?? m.color);
        else m.color.copy(tmpColor.setHex(sku.color));
        if (locked) m.color.multiplyScalar(0.3);
        if (ordered) {
          m.emissive.setHex(remaining ? 0xffa630 : 0x2bbf5a);
          m.emissiveIntensity = remaining ? 0.55 : 0.4;
        } else {
          m.emissive.setRGB(0, 0, 0);
          m.emissiveIntensity = 0;
        }
        m.opacity = 1;
      }
      node.label.visible = !locked;
      node.labelMat.opacity = locked ? 0 : ordered ? 1 : 0.92;
    });
  }
  function setStocked(count: number): void {
    stockedCount = Math.max(0, Math.min(SKUS.length, count));
    applyProductLook();
  }
  setStocked(SKUS.length);

  // glowing ring under the selected customer target
  const selectRing = new THREE.Mesh(
    new THREE.RingGeometry(0.34, 0.46, 40),
    new THREE.MeshBasicMaterial({ color: 0xffd46a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
  );
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.y = 0.03;
  selectRing.visible = false;
  scene.add(selectRing);
  let selectedCustomerId: number | null = null;
  let lookTime = 0;

  const venue: Venue = {
    scene,
    camera,
    renderer,
    controls,
    customers,
    kitMounted: false,
    resize(width: number, height: number, portrait?: boolean) {
      const w = Math.max(1, width);
      const h = Math.max(1, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // portrait = viewport orientation (the CSS band), NOT the band canvas aspect:
      // a tablet portrait band canvas can be wider than tall yet still needs CAM_PORT.
      const isPortrait = portrait ?? camera.aspect < 1;
      portraitMode = isPortrait;
      applyCameraPreset(isPortrait);
      camera.updateProjectionMatrix();
    },
    render() {
      controls.update();
      renderer.render(scene, camera);
    },
    update,
    animate,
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
    setOrderState(ordered: string[], taken: string[]) {
      const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
      if (same(ordered, orderedIds) && same(taken, takenIds)) return;
      orderedIds = [...ordered];
      takenIds = [...taken];
      applyProductLook();
    },
    setSelectedCustomer(id: number | null) {
      selectedCustomerId = id;
    },
    resetCamera() {
      applyCameraPreset(portraitMode, true);
    },
    project,
    productScreenPositions,
  };

  void tryMountKit();
  return venue;
}
