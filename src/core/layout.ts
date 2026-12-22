/**
 * Warung Madura 3D — pure 2D layout/collision helpers for the customer area
 * (no THREE / DOM imports; mirrored by the greybox in src/scene.ts).
 *
 * The prop footprints below are the actual x/z bounding boxes of the kit v2
 * props (public/assets/models/warung/kit.glb), measured from the GLB accessors.
 */

export interface Point2 {
  x: number;
  z: number;
}

export interface RectObstacle {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** customer capsule radius (m) used for clearance checks */
export const CUSTOMER_RADIUS = 0.24;

/** Floor-level props that customers must not walk into (kit v2 footprints, metres). */
export const KIT_PROP_FOOTPRINTS: RectObstacle[] = [
  { id: 'stool_1', minX: 0.16, maxX: 0.52, minZ: 0.84, maxZ: 1.2 },
  { id: 'stool_2', minX: -1.87, maxX: -1.53, minZ: 1.15, maxZ: 1.49 },
  { id: 'stool_3', minX: -1.34, maxX: -0.96, minZ: 1.21, maxZ: 1.59 },
  { id: 'counter', minX: 0.52, maxX: 1.84, minZ: 1.22, maxZ: 1.88 },
  { id: 'fold_chair', minX: -0.02, maxX: 0.42, minZ: 1.84, maxZ: 2.01 },
  { id: 'basket_1', minX: -0.02, maxX: 0.38, minZ: 1.43, maxZ: 1.77 },
  { id: 'box_3', minX: -1.09, maxX: -0.71, minZ: 1.62, maxZ: 1.94 },
  { id: 'crate_3', minX: -2.65, maxX: -2.11, minZ: 1.44, maxZ: 1.88 },
];

/** Waiting spots: slot 0 is the contract spot in front of the counter, slot 1 is clear of stool_1. */
export const SLOT_POSITIONS: Point2[] = [
  { x: 1.7, z: 0.9 },
  { x: -0.5, z: 0.9 },
  // third spot used during rush hour (clear of stool_1 / counter)
  { x: 0.6, z: 0.55 },
];

/** Defensive fallback spots used if a kit prop ever overlaps a primary slot. */
export const SLOT_FALLBACKS: Point2[] = [
  { x: 1.6, z: 0.4 },
  { x: -0.5, z: 0.3 },
  { x: 0.7, z: 0.4 },
];

/** Shared approach from the door to the front of the shelves. */
export const ENTRY_CORE: Point2[] = [
  { x: 2.35, z: 2.45 },
  { x: 2.35, z: 1.35 },
  { x: 2.0, z: 0.7 },
];

/** Per-slot detour around stool_1 (slot 0 needs none). */
export const SLOT_MID: Point2[][] = [
  [],
  [
    { x: 1.5, z: 0.3 },
    { x: -0.5, z: 0.3 },
  ],
  [
    { x: 1.5, z: 0.3 },
    { x: 1.0, z: 0.35 },
  ],
];

/** Beyond the doorway (outside, +Z). */
export const EXIT_OUTSIDE: Point2[] = [{ x: 2.35, z: 4.0 }];

/** Finite, non-empty rect (an Empty node / zero-size Box3 is rejected). */
export function isValidObstacleRect(rect: RectObstacle): boolean {
  return (
    Number.isFinite(rect.minX) &&
    Number.isFinite(rect.maxX) &&
    Number.isFinite(rect.minZ) &&
    Number.isFinite(rect.maxZ) &&
    rect.maxX > rect.minX &&
    rect.maxZ > rect.minZ
  );
}

/**
 * Merge measured kit prop bboxes with the static contract footprints: any
 * prop whose kit node is missing/empty (e.g. an Empty helper without geometry)
 * falls back to its KIT_PROP_FOOTPRINTS rect, so slot validation never goes
 * silent just because a bbox could not be measured.
 */
export function mergeKitObstacles(
  measured: ReadonlyMap<string, RectObstacle>,
  fallback: RectObstacle[] = KIT_PROP_FOOTPRINTS,
): RectObstacle[] {
  return fallback.map((base) => {
    const m = measured.get(base.id);
    return m && isValidObstacleRect(m)
      ? { id: base.id, minX: m.minX, maxX: m.maxX, minZ: m.minZ, maxZ: m.maxZ }
      : { ...base };
  });
}

/** True when a circle (customer capsule footprint) overlaps the axis-aligned rect. */
export function circleHitsRect(x: number, z: number, radius: number, rect: RectObstacle): boolean {
  return x + radius > rect.minX && x - radius < rect.maxX && z + radius > rect.minZ && z - radius < rect.maxZ;
}

/** True when a customer centred at point clears every obstacle by at least its radius. */
export function collisionFree(point: Point2, obstacles: RectObstacle[] = KIT_PROP_FOOTPRINTS, radius = CUSTOMER_RADIUS): boolean {
  return !obstacles.some((o) => circleHitsRect(point.x, point.z, radius, o));
}

/** Sample every polyline segment (5 cm steps) and verify the whole walk stays clear. */
export function pathCollisionFree(points: Point2[], obstacles: RectObstacle[] = KIT_PROP_FOOTPRINTS, radius = CUSTOMER_RADIUS): boolean {
  if (!points.length) return true;
  if (points.length === 1) return collisionFree(points[0], obstacles, radius);
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / 0.05));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      if (!collisionFree(p, obstacles, radius)) return false;
    }
  }
  return true;
}

/** Waypoints from outside the door to the waiting spot of `slotIndex`. */
export function entryPath(slotIndex: number, slots: Point2[] = SLOT_POSITIONS): Point2[] {
  return [...ENTRY_CORE, ...SLOT_MID[slotIndex], slots[slotIndex]];
}

/** Waypoints from the waiting spot of `slotIndex` back out through the door. */
export function exitPath(slotIndex: number, slots: Point2[] = SLOT_POSITIONS): Point2[] {
  return [...[...SLOT_MID[slotIndex]].reverse(), ...[...ENTRY_CORE].reverse(), ...EXIT_OUTSIDE];
}

/** Keep the primary slot if it is clear, otherwise shift to a collision-free fallback. */
export function resolveSafeSlot(
  slotIndex: number,
  obstacles: RectObstacle[] = KIT_PROP_FOOTPRINTS,
  slots: Point2[] = SLOT_POSITIONS,
  fallbacks: Point2[] = SLOT_FALLBACKS,
): { slot: Point2; shifted: boolean } {
  const primary = slots[slotIndex];
  if (collisionFree(primary, obstacles)) return { slot: primary, shifted: false };
  const fallback = fallbacks.find((f) => collisionFree(f, obstacles)) ?? fallbacks[slotIndex] ?? primary;
  return { slot: fallback, shifted: true };
}

/**
 * Portrait band camera clips geometry in front of the room (z > clipZ), so
 * walking paths are trimmed to the visible side: entry starts at the doorway
 * plane (no pop-in from behind the clipped front wall) and exit stops there.
 */
export function clipEntryPathToZ(points: Point2[], clipZ: number): Point2[] {
  const out: Point2[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.z <= clipZ) {
      if (!out.length && i > 0 && points[i - 1].z > clipZ) {
        const prev = points[i - 1];
        const t = (clipZ - prev.z) / (p.z - prev.z);
        out.push({ x: prev.x + (p.x - prev.x) * t, z: clipZ });
      }
      out.push({ x: p.x, z: p.z });
    } else if (out.length) {
      break;
    }
  }
  return out;
}

export function clipExitPathToZ(points: Point2[], clipZ: number): Point2[] {
  const out: Point2[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.z <= clipZ) {
      out.push({ x: p.x, z: p.z });
      continue;
    }
    if (out.length) {
      const prev = points[i - 1];
      const t = (clipZ - prev.z) / (p.z - prev.z);
      out.push({ x: prev.x + (p.x - prev.x) * t, z: clipZ });
    }
    break;
  }
  return out;
}
