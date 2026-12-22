import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_RADIUS,
  ENTRY_CORE,
  EXIT_OUTSIDE,
  KIT_PROP_FOOTPRINTS,
  SLOT_FALLBACKS,
  isValidObstacleRect,
  mergeKitObstacles,
  SLOT_MID,
  SLOT_POSITIONS,
  circleHitsRect,
  collisionFree,
  entryPath,
  exitPath,
  pathCollisionFree,
  resolveSafeSlot,
  type Point2,
  type RectObstacle,
} from '../src/core/layout';

function samplePath(points: Point2[], radius = CUSTOMER_RADIUS): Point2[] {
  const out: Point2[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(dist / 0.05));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    }
  }
  return out;
}

describe('waiting slots vs kit prop footprints', () => {
  it('both primary slots clear every kit prop', () => {
    for (const slot of SLOT_POSITIONS) {
      expect(collisionFree(slot, KIT_PROP_FOOTPRINTS)).toBe(true);
    }
  });

  it('regression: old slot 2 (0.5, 0.9) collided with stool_1', () => {
    const stool1 = KIT_PROP_FOOTPRINTS.find((o) => o.id === 'stool_1')!;
    expect(stool1).toMatchObject({ minX: 0.16, maxX: 0.52, minZ: 0.84, maxZ: 1.2 });
    expect(circleHitsRect(0.5, 0.9, CUSTOMER_RADIUS, stool1)).toBe(true);
    expect(collisionFree({ x: 0.5, z: 0.9 }, KIT_PROP_FOOTPRINTS)).toBe(false);
  });

  it('slot 2 is well clear of stool_1 and stool_3', () => {
    const slot2 = SLOT_POSITIONS[1];
    for (const id of ['stool_1', 'stool_2', 'stool_3', 'counter']) {
      const rect = KIT_PROP_FOOTPRINTS.find((o) => o.id === id)!;
      expect(circleHitsRect(slot2.x, slot2.z, CUSTOMER_RADIUS, rect)).toBe(false);
    }
  });

  it('fallback slots are collision-free too', () => {
    for (const fb of SLOT_FALLBACKS) {
      expect(collisionFree(fb, KIT_PROP_FOOTPRINTS)).toBe(true);
    }
  });
});

describe('customer entry / exit paths', () => {
  it('entry paths for both slots avoid every prop and pass through the doorway', () => {
    for (let slot = 0; slot < SLOT_POSITIONS.length; slot++) {
      const pathPts = entryPath(slot);
      expect(pathCollisionFree(pathPts, KIT_PROP_FOOTPRINTS)).toBe(true);
      expect(pathPts[0]).toEqual(ENTRY_CORE[0]);
      expect(pathPts.at(-1)).toEqual(SLOT_POSITIONS[slot]);
      // sampled points confirm no diagonal shortcut through stool_1 / counter
      for (const p of samplePath(pathPts)) {
        expect(collisionFree(p, KIT_PROP_FOOTPRINTS)).toBe(true);
      }
    }
  });

  it('regression: the old straight path to the old slot 2 hit stool_1', () => {
    const oldPath: Point2[] = [
      { x: 2.35, z: 1.15 },
      { x: 0.5, z: 0.9 },
    ];
    expect(pathCollisionFree(oldPath, KIT_PROP_FOOTPRINTS)).toBe(false);
  });

  it('slot 2 routes around the front of stool_1 via its detour waypoints', () => {
    const pathPts = entryPath(1);
    expect(pathPts).toEqual([...ENTRY_CORE, ...SLOT_MID[1], SLOT_POSITIONS[1]]);
    expect(pathCollisionFree(pathPts, KIT_PROP_FOOTPRINTS)).toBe(true);
  });

  it('exit paths for both slots avoid every prop and end outside', () => {
    for (let slot = 0; slot < SLOT_POSITIONS.length; slot++) {
      const pathPts = exitPath(slot);
      expect(pathCollisionFree(pathPts, KIT_PROP_FOOTPRINTS)).toBe(true);
      expect(pathPts.at(-1)).toEqual(EXIT_OUTSIDE[0]);
    }
  });
});

describe('resolveSafeSlot (defensive kit validation)', () => {
  const stoolAtSlot0: RectObstacle[] = [
    { id: 'stool_1', minX: 1.6, maxX: 1.8, minZ: 0.8, maxZ: 1.0 },
    { id: 'counter', minX: 0.52, maxX: 1.84, minZ: 1.22, maxZ: 1.88 },
  ];

  it('keeps the primary slot when it is clear', () => {
    const res = resolveSafeSlot(0, KIT_PROP_FOOTPRINTS);
    expect(res.shifted).toBe(false);
    expect(res.slot).toEqual(SLOT_POSITIONS[0]);
  });

  it('reports shifted and returns a collision-free fallback when a prop overlaps a slot', () => {
    const res = resolveSafeSlot(0, stoolAtSlot0);
    expect(res.shifted).toBe(true);
    expect(res.slot).not.toEqual(SLOT_POSITIONS[0]);
    expect(collisionFree(res.slot, stoolAtSlot0)).toBe(true);
  });

  it('works with custom obstacle lists / custom slots', () => {
    const custom: RectObstacle[] = [{ id: 'blocker', minX: -1, maxX: 1, minZ: -1, maxZ: 1 }];
    const customSlots: Point2[] = [
      { x: 0, z: 0 },
      { x: 3, z: 3 },
    ];
    const customFallbacks: Point2[] = [
      { x: 5, z: 5 },
      { x: 2, z: 2 },
    ];
    expect(resolveSafeSlot(0, custom, customSlots, customFallbacks)).toEqual({ slot: { x: 5, z: 5 }, shifted: true });
    expect(resolveSafeSlot(1, custom, customSlots, customFallbacks)).toEqual({ slot: { x: 3, z: 3 }, shifted: false });
  });
});


describe('mergeKitObstacles (empty Box3 / missing kit props fall back to footprints)', () => {
  it('returns every static footprint when nothing could be measured', () => {
    const merged = mergeKitObstacles(new Map());
    expect(merged).toEqual(KIT_PROP_FOOTPRINTS);
  });

  it('rejects NaN / inverted / zero-size measured rects and keeps the fallback', () => {
    const bad = [
      { id: 'stool_1', minX: NaN, maxX: 1, minZ: 0, maxZ: 1 },
      { id: 'stool_2', minX: 2, maxX: 1, minZ: 0, maxZ: 1 },
      { id: 'stool_3', minX: 0, maxX: 0, minZ: 0, maxZ: 1 },
      { id: 'counter', minX: -Infinity, maxX: 1, minZ: 0, maxZ: 1 },
    ];
    expect(bad.every((r) => !isValidObstacleRect(r))).toBe(true);
    const merged = mergeKitObstacles(new Map(bad.map((r) => [r.id, r])));
    expect(merged).toEqual(KIT_PROP_FOOTPRINTS);
    expect(merged).toHaveLength(KIT_PROP_FOOTPRINTS.length);
  });

  it('uses valid measured bboxes and fills only the missing/empty props from the fallback', () => {
    const measured = new Map<string, RectObstacle>([
      ['stool_1', { id: 'stool_1', minX: -2, maxX: -1, minZ: -1, maxZ: 0 }],
      ['counter', { id: 'counter', minX: 0, maxX: 0.5, minZ: 0, maxZ: 0.5 }],
    ]);
    const merged = mergeKitObstacles(measured);
    expect(merged).toHaveLength(KIT_PROP_FOOTPRINTS.length);
    expect(merged.find((o) => o.id === 'stool_1')).toMatchObject({ minX: -2, maxX: -1, minZ: -1, maxZ: 0 });
    expect(merged.find((o) => o.id === 'counter')).toMatchObject({ minX: 0, maxX: 0.5 });
    expect(merged.find((o) => o.id === 'stool_2')).toEqual(KIT_PROP_FOOTPRINTS.find((o) => o.id === 'stool_2'));
    // validation still blocks a slot once a measured prop covers it
    expect(collisionFree({ x: -1.5, z: -0.1 }, merged)).toBe(false);
  });
});
