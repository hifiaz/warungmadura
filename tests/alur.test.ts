import { describe, expect, it } from 'vitest';
import { anchorRadii, minAnchorSpacing, nearestAnchor, pickAnchorCandidate, type AnchorPoint } from '../src/core/picking';
import { addToCart, serveDiff, serveDiffText, takenFrom } from '../src/core/serve';

const pt = (id: string, x: number, y: number, visible = true): AnchorPoint => ({ id, x, y, visible });
const ALL = ['kopi', 'teh', 'air', 'mie', 'snack', 'roti', 'susu', 'kaleng', 'sabun', 'rokok'];
const STOCK6 = ALL.slice(0, 6);

describe('pickAnchorCandidate (ordered > stocked, locked never picked)', () => {
  const points = [pt('kopi', 100, 100), pt('teh', 200, 100), pt('air', 300, 100), pt('mie', 100, 180), pt('rokok', 380, 220)];
  const opts = { stocked: [...STOCK6, 'susu', 'kaleng', 'sabun', 'rokok'], orderedRadius: 60, anchorRadius: 30 };

  it('prefers an ordered anchor over a nearer non-ordered stocked anchor', () => {
    // tap at (210,105): tea anchor is 10px away, ordered air is 90px away (> radius) -> air must be within larger orderedRadius
    const wide = { ...opts, orderedRadius: 95 };
    const pick = pickAnchorCandidate(points, 210, 105, { ...wide, ordered: ['air'] });
    expect(pick).toMatchObject({ id: 'air', via: 'ordered' });
  });

  it('falls back to the nearest stocked anchor when no ordered product is in range', () => {
    const pick = pickAnchorCandidate(points, 200, 110, { ...opts, ordered: ['rokok'] });
    expect(pick).toMatchObject({ id: 'teh', via: 'anchor' });
  });

  it('never picks locked or invisible anchors', () => {
    const locked = [pt('rokok', 100, 100), pt('mie', 104, 100, false), pt('teh', 300, 300)];
    expect(pickAnchorCandidate(locked, 102, 100, { stocked: STOCK6, ordered: ['rokok', 'mie'], orderedRadius: 60, anchorRadius: 30 })).toBeNull();
    expect(nearestAnchor([pt('mie', 104, 100, false)], 104, 100, 30)).toBeNull();
  });

  it('returns null when nothing is within either radius', () => {
    expect(pickAnchorCandidate(points, 500, 500, { ...opts, ordered: ['air'] })).toBeNull();
  });

  it('ordered tier uses the larger radius, anchor tier the normal radius', () => {
    const p = [pt('teh', 150, 100)];
    expect(pickAnchorCandidate(p, 100, 100, { stocked: ['teh'], ordered: ['teh'], orderedRadius: 60, anchorRadius: 30 })).toMatchObject({ id: 'teh', via: 'ordered' });
    expect(pickAnchorCandidate(p, 100, 100, { stocked: ['teh'], ordered: [], orderedRadius: 60, anchorRadius: 30 })).toBeNull();
  });

  it('handles empty input and reports spacing', () => {
    expect(pickAnchorCandidate([], 10, 10, { stocked: STOCK6, orderedRadius: 60, anchorRadius: 30 })).toBeNull();
    expect(minAnchorSpacing([])).toBe(Infinity);
    expect(minAnchorSpacing([pt('a', 0, 0), pt('b', 64, 0), pt('c', 0, 128)])).toBe(64);
    expect(anchorRadii(844, 390)).toEqual({ orderedRadius: 39, anchorRadius: 25.35 });
    expect(anchorRadii(390, 844).orderedRadius).toBe(39);
  });
});

describe('cart/serve matching (forgiving mismatch flow)', () => {
  const names: Record<string, string> = { teh: 'Teh Celup', mie: 'Mie Instan', air: 'Air Mineral' };
  const nameOf = (id: string) => names[id] ?? id;

  it('serveDiff reports exact, missing and extra items without mutating', () => {
    expect(serveDiff(['air', 'mie'], ['mie', 'air'])).toEqual({ ok: true, missing: [], extra: [] });
    expect(serveDiff(['teh'], ['air'])).toEqual({ ok: false, missing: ['air'], extra: ['teh'] });
    expect(serveDiff([], ['mie', 'air'])).toEqual({ ok: false, missing: ['mie', 'air'], extra: [] });
    expect(serveDiff(['air'], ['air', 'mie'])).toEqual({ ok: false, missing: ['mie'], extra: [] });
  });

  it('serveDiffText spells out shortage and excess', () => {
    const diff = serveDiff(['teh', 'teh'], ['mie', 'air']);
    expect(serveDiffText(diff, nameOf)).toBe('Kurang: Mie Instan, Air Mineral · Lebih: Teh Celup, Teh Celup');
    expect(serveDiffText(serveDiff(['air'], ['air']), nameOf)).toBe('Cocok dengan pesanan');
  });

  it('addToCart blocks duplicates beyond the ordered count and reports "enough"', () => {
    const order = ['teh', 'air'];
    const one = addToCart([], 'teh', order);
    expect(one).toEqual({ ok: true, cart: ['teh'] });
    const two = addToCart(one.cart, 'teh', order);
    expect(two).toEqual({ ok: false, reason: 'enough', cart: ['teh'] });
    // double-tap without a target still cannot duplicate
    expect(addToCart(['air'], 'air', null)).toEqual({ ok: false, reason: 'enough', cart: ['air'] });
  });

  it('addToCart caps the cart at 3 items', () => {
    const full = addToCart(['kopi', 'teh', 'air'], 'mie', null, 3);
    expect(full).toEqual({ ok: false, reason: 'full', cart: ['kopi', 'teh', 'air'] });
    expect(addToCart(['kopi'], 'mie', ['mie', 'air'], 3)).toEqual({ ok: true, cart: ['kopi', 'mie'] });
  });

  it('takenFrom marks ordered items present in the cart, consuming stock', () => {
    expect(takenFrom(['air', 'mie'], ['mie', 'air'])).toEqual(['mie', 'air']);
    expect(takenFrom(['teh'], ['mie', 'air'])).toEqual([]);
    expect(takenFrom(['teh', 'teh'], ['teh', 'air'])).toEqual(['teh']);
  });
});
