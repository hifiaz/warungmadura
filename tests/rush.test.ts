import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_TYPES,
  CUSTOMER_TYPE_DEFS,
  customerTypeDef,
  newGame,
  patienceMax,
  rollCustomerType,
  rollOrder,
  serveCart,
  tipFor,
} from '../src/core/game';
import {
  RUSH,
  clockRate,
  createRushState,
  maxActiveCustomers,
  resetRush,
  rushSpawnInterval,
  shouldStartRush,
  startRush,
  tickRush,
} from '../src/core/rush';
import { ENTRY_CORE, EXIT_OUTSIDE, SLOT_FALLBACKS, SLOT_POSITIONS, clipEntryPathToZ, clipExitPathToZ, collisionFree, entryPath, exitPath, pathCollisionFree } from '../src/core/layout';

function seq(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

function counts(values: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}

describe('customer types', () => {
  it('defines the three types with the specified patience/tip multipliers and order sizes', () => {
    expect(CUSTOMER_TYPES).toEqual(['biasa', 'buru', 'royal']);
    expect(CUSTOMER_TYPE_DEFS.biasa).toMatchObject({ patienceMult: 1, tipMult: 1, minItems: 1, maxItems: 2 });
    expect(CUSTOMER_TYPE_DEFS.buru).toMatchObject({ patienceMult: 0.65, tipMult: 1.5, minItems: 1, maxItems: 1 });
    expect(CUSTOMER_TYPE_DEFS.royal).toMatchObject({ patienceMult: 1.3, tipMult: 1.8, minItems: 2, maxItems: 3 });
    expect(customerTypeDef('nope' as never).id).toBe('biasa');
  });

  it('scales patienceMax by type (upgrades included) without changing the base', () => {
    const st = newGame();
    expect(patienceMax(st)).toBe(18);
    expect(patienceMax(st, 'biasa')).toBe(18);
    expect(patienceMax(st, 'buru')).toBe(Math.round(18 * 0.65)); // 12
    expect(patienceMax(st, 'royal')).toBe(Math.round(18 * 1.3)); // 23
    st.upgrades.patience = 3; // base 36
    expect(patienceMax(st)).toBe(36);
    expect(patienceMax(st, 'buru')).toBe(Math.round(36 * 0.65));
    expect(patienceMax(st, 'royal')).toBe(Math.round(36 * 1.3));
  });

  it('scales the tip by type and keeps item prices untouched', () => {
    const frac = 0.8;
    const base = tipFor(frac, 1, 1); // biasa
    const buruTip = tipFor(frac, 1, 1, 1.5);
    const royalTip = tipFor(frac, 1, 1, 1.8);
    expect(buruTip).toBeGreaterThan(base);
    expect(royalTip).toBeGreaterThan(buruTip);
    // invalid tip multiplier falls back to 1
    expect(tipFor(frac, 1, 1, NaN)).toBe(base);
    expect(tipFor(frac, 1, 1, 0)).toBe(base);
    // serveCart applies the type multiplier; base stays 5000 for air
    const st = newGame();
    const biasa = serveCart(st, ['air'], ['air'], { patienceFrac: 0.8, type: 'biasa' });
    const st2 = newGame();
    const buru = serveCart(st2, ['air'], ['air'], { patienceFrac: 0.8, type: 'buru' });
    const st3 = newGame();
    const royal = serveCart(st3, ['air'], ['air'], { patienceFrac: 0.8, type: 'royal' });
    expect([biasa, buru, royal].every((r) => r.ok && r.base === 5000)).toBe(true);
    if (biasa.ok && buru.ok && royal.ok) {
      expect(buru.tip).toBeGreaterThan(biasa.tip);
      expect(royal.tip).toBeGreaterThan(buru.tip);
    }
  });

  it('rolls type-specific order sizes (buru 1, royal 2-3, biasa 1-2) from stocked SKUs', () => {
    const st = newGame();
    for (const r of [0.1, 0.4, 0.9]) {
      for (const id of rollOrder(seq([r, 0.1, 0.2, 0.3]), st, 'buru')) expect(id).toBeTruthy();
      expect(rollOrder(seq([r, 0.1, 0.2, 0.3]), st, 'buru')).toHaveLength(1);
      const royal = rollOrder(seq([r, 0.1, 0.2, 0.3]), st, 'royal');
      expect(royal.length).toBeGreaterThanOrEqual(2);
      expect(royal.length).toBeLessThanOrEqual(3);
      expect(new Set(royal).size).toBe(royal.length);
      const biasa = rollOrder(seq([r, 0.1, 0.2, 0.3]), st, 'biasa');
      expect([1, 2]).toContain(biasa.length);
    }
    // royal order respects the shelf pool (6 stocked at level 0 → 2..3 distinct)
    const pool = new Set(['kopi', 'teh', 'air', 'mie', 'snack', 'roti']);
    for (let i = 0; i < 30; i++) {
      for (const id of rollOrder(() => Math.random(), st, 'royal')) expect(pool.has(id)).toBe(true);
    }
  });

  it('distribution is deterministic and balanced (normal + rush bias to buru)', () => {
    expect(rollCustomerType(seq([0.0, 0.5]))).toBe('buru');
    expect(rollCustomerType(seq([0.5, 0.5]))).toBe('biasa');
    expect(rollCustomerType(seq([0.9, 0.9]))).toBe('royal');
    expect(rollCustomerType(seq([0.5]), true)).toBe('biasa');
    expect(rollCustomerType(seq([0.3]), true)).toBe('buru');
    expect(rollCustomerType(seq([0.6]), true)).toBe('biasa');
    expect(rollCustomerType(seq([0.95]), true)).toBe('royal');
    // deterministic for the same RNG stream
    const stream = () => seq([0.1, 0.6, 0.9, 0.2, 0.75, 0.85, 0.05, 0.5]);
    const a = Array.from({ length: 200 }, () => rollCustomerType(stream()));
    const b = Array.from({ length: 200 }, () => rollCustomerType(stream()));
    expect(a).toEqual(b);
    // every type appears, royal stays a fixed 20% slice
    const normal = counts(Array.from({ length: 1000 }, () => rollCustomerType(() => Math.random())));
    expect(normal.royal).toBeGreaterThan(120);
    expect(normal.royal).toBeLessThan(280);
    expect(normal.buru).toBeGreaterThan(120);
    expect(normal.biasa).toBeGreaterThan(480);
    const rush = counts(Array.from({ length: 1000 }, () => rollCustomerType(() => Math.random(), true)));
    expect(rush.buru).toBeGreaterThan(normal.buru);
    expect(rush.buru).toBeGreaterThan(360);
  });
});

describe('rush hour schedule', () => {
  it('starts after the 2nd spawned customer (only when more remain), once per day', () => {
    const st = createRushState();
    expect(shouldStartRush(st, 1, 2)).toBe(false);
    expect(shouldStartRush(st, 2, 0)).toBe(false); // nothing left to spawn
    expect(shouldStartRush(st, 2, 1)).toBe(true);
    expect(startRush(st)).toBe(true);
    expect(st).toMatchObject({ active: true, started: true, remaining: RUSH.duration });
    expect(startRush(st)).toBe(false);
    expect(shouldStartRush(st, 5, 3)).toBe(false);
  });

  it('uses faster spawns, +1 active slot and faster clock only while active', () => {
    const st = createRushState();
    expect(rushSpawnInterval(st)).toBe(RUSH.spawnIntervalNormal);
    expect(maxActiveCustomers(st)).toBe(2);
    expect(clockRate(st)).toBe(1);
    startRush(st);
    expect(rushSpawnInterval(st)).toBe(0.8);
    expect(maxActiveCustomers(st)).toBe(3);
    expect(clockRate(st)).toBe(1.6);
  });

  it('ends after the duration and resets cleanly for the next day', () => {
    const st = createRushState();
    startRush(st);
    expect(tickRush(st, 5)).toBe('active');
    expect(st.remaining).toBe(7);
    expect(tickRush(st, 6.9)).toBe('active');
    expect(st.active).toBe(true);
    expect(tickRush(st, 0.2)).toBe('ended');
    expect(st.active).toBe(false);
    expect(st.remaining).toBe(0);
    expect(rushSpawnInterval(st)).toBe(RUSH.spawnIntervalNormal);
    expect(maxActiveCustomers(st)).toBe(2);
    expect(tickRush(st, 1)).toBe('none');
    resetRush(st);
    expect(st).toEqual({ active: false, remaining: 0, started: false });
    expect(shouldStartRush(st, 2, 1)).toBe(true); // can start again next day
  });

  it('freezes while paused/background (dt 0 or invalid keeps the timer)', () => {
    const st = createRushState();
    startRush(st);
    tickRush(st, 3); // 9 left
    expect(tickRush(st, 0)).toBe('active');
    expect(tickRush(st, -5)).toBe('active');
    expect(tickRush(st, NaN)).toBe('active');
    expect(tickRush(st, Infinity)).toBe('active');
    expect(st.remaining).toBe(9);
    expect(st.active).toBe(true);
    expect(tickRush(st, 9)).toBe('ended');
  });
});

describe('rush third customer slot', () => {
  it('adds a collision-free third waiting spot with clear entry/exit paths', () => {
    expect(SLOT_POSITIONS).toHaveLength(3);
    expect(SLOT_FALLBACKS).toHaveLength(3);
    for (const slot of SLOT_POSITIONS) expect(collisionFree(slot)).toBe(true);
    for (const fb of SLOT_FALLBACKS) expect(collisionFree(fb)).toBe(true);
    for (let i = 0; i < SLOT_POSITIONS.length; i++) {
      expect(pathCollisionFree(entryPath(i))).toBe(true);
      expect(pathCollisionFree(exitPath(i))).toBe(true);
      expect(entryPath(i).at(-1)).toEqual(SLOT_POSITIONS[i]);
    }
    // the three waiting spots do not overlap each other
    for (let i = 0; i < SLOT_POSITIONS.length; i++) {
      for (let j = i + 1; j < SLOT_POSITIONS.length; j++) {
        const d = Math.hypot(SLOT_POSITIONS[i].x - SLOT_POSITIONS[j].x, SLOT_POSITIONS[i].z - SLOT_POSITIONS[j].z);
        expect(d).toBeGreaterThan(0.6);
      }
    }
  });
});

describe('portrait band path clipping', () => {
  it('trims entry/exit paths to the visible side of the portrait clip plane', () => {
    const CLIP = 1.98;
    for (let slot = 0; slot < SLOT_POSITIONS.length; slot++) {
      const entry = clipEntryPathToZ(entryPath(slot), CLIP);
      // starts at the doorway plane, never behind the portrait clipping plane
      expect(entry[0].z).toBeCloseTo(CLIP, 5);
      expect(entry.every((p) => p.z <= CLIP + 1e-9)).toBe(true);
      expect(entry.at(-1)).toEqual(SLOT_POSITIONS[slot]);
      expect(pathCollisionFree(entry)).toBe(true);
      // the original (landscape) entry still starts outside at the door core
      expect(entryPath(slot)[0]).toEqual(ENTRY_CORE[0]);

      const exit = clipExitPathToZ(exitPath(slot), CLIP);
      expect(exit.every((p) => p.z <= CLIP + 1e-9)).toBe(true);
      expect(exit.at(-1)!.z).toBeCloseTo(CLIP, 5);
      expect(exit[0]).toEqual(exitPath(slot)[0]);
      expect(pathCollisionFree(exit)).toBe(true);
      // the original exit still ends outside
      expect(exitPath(slot).at(-1)).toEqual(EXIT_OUTSIDE[0]);
    }
    // paths already inside the plane are untouched
    const inside = [{ x: 0, z: 0 }, { x: 0.5, z: 0.5 }];
    expect(clipEntryPathToZ(inside, CLIP)).toEqual(inside);
    expect(clipExitPathToZ(inside, CLIP)).toEqual(inside);
  });
});
