import { describe, expect, it } from 'vitest';
import {
  TAG_GAP,
  TAG_MARGIN,
  TAG_MIN_SCALE,
  layoutOrderTags,
  rectsOverlap,
  type TagAnchor,
  type TagViewport,
} from '../src/core/tags';

const vp = (width: number, height: number, safeTop = 60, safeBottom = height - 100): TagViewport => ({
  width,
  height,
  safeTop,
  safeBottom,
});

const tag = (id: number, anchorX: number, anchorY: number, width = 150, height = 42): TagAnchor => ({
  id,
  anchorX,
  anchorY,
  width,
  height,
});

describe('layoutOrderTags', () => {
  it('places a single tag above its anchor, horizontally clamped to the viewport', () => {
    const [p] = layoutOrderTags([tag(1, 500, 200)], vp(844, 390));
    expect(p.y).toBe(200 - TAG_GAP - 42);
    expect(p.x).toBe(500 - 75);
    expect(p.scale).toBe(1);
    // near the right edge: still fully inside the viewport
    const [edge] = layoutOrderTags([tag(1, 830, 200)], vp(844, 390));
    expect(edge.x + edge.width).toBeLessThanOrEqual(844 - TAG_MARGIN);
    expect(edge.x).toBeGreaterThanOrEqual(TAG_MARGIN);
  });

  it('queues vertically and never overlaps when two customers project close together (portrait)', () => {
    const placements = layoutOrderTags([tag(1, 290, 350, 160, 44), tag(2, 300, 352, 130, 44)], vp(390, 844, 75, 736));
    const [a, b] = placements;
    const ra = { x: a.x, y: a.y, width: a.width, height: a.height };
    const rb = { x: b.x, y: b.y, width: b.width, height: b.height };
    expect(rectsOverlap(ra, rb)).toBe(false);
    expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(44);
    // lower anchor (tag 2) sits below the upper one
    expect(b.y).toBeGreaterThan(a.y);
    // both stay above the anchor and inside the safe area
    for (const p of placements) {
      expect(p.y).toBeGreaterThanOrEqual(75);
      expect(p.y + p.height).toBeLessThanOrEqual(736);
    }
    // the lower tag keeps its bottom at the anchor minus gap
    expect(b.y + b.height).toBe(352 - TAG_GAP);
  });

  it('keeps widely separated tags on the same row (landscape customers left/right)', () => {
    const placements = layoutOrderTags([tag(1, 420, 160, 150, 42), tag(2, 700, 150, 150, 42)], vp(844, 390, 58, 290));
    expect(placements[0].y).toBe(160 - TAG_GAP - 42);
    expect(placements[1].y).toBe(150 - TAG_GAP - 42);
    expect(rectsOverlap(
      { x: placements[0].x, y: placements[0].y, width: placements[0].width, height: placements[0].height },
      { x: placements[1].x, y: placements[1].y, width: placements[1].width, height: placements[1].height },
    )).toBe(false);
  });

  it('shifts the whole stack below the HUD when the upper tag would run under the pills/hint', () => {
    const placements = layoutOrderTags([tag(1, 520, 130, 150, 42), tag(2, 530, 132, 150, 42)], vp(844, 390, 78, 280));
    const [a, b] = placements;
    for (const p of placements) {
      expect(p.y).toBeGreaterThanOrEqual(78);
      expect(p.y + p.height).toBeLessThanOrEqual(280);
      expect(p.scale).toBe(1);
    }
    expect(rectsOverlap(
      { x: a.x, y: a.y, width: a.width, height: a.height },
      { x: b.x, y: b.y, width: b.width, height: b.height },
    )).toBe(false);
    // the top tag is clamped exactly to safeTop
    expect(Math.min(a.y, b.y)).toBe(78);
  });

  it('scales the stack down when the vertical space between HUD and cart is too tight', () => {
    const placements = layoutOrderTags(
      [tag(1, 200, 200, 150, 42), tag(2, 205, 202, 150, 42), tag(3, 210, 204, 150, 42)],
      vp(390, 300, 60, 180),
    );
    for (const p of placements) {
      expect(p.y).toBeGreaterThanOrEqual(60);
      expect(p.y + p.height).toBeLessThanOrEqual(180);
      expect(p.scale).toBeLessThan(1);
      expect(p.scale).toBeGreaterThanOrEqual(TAG_MIN_SCALE);
    }
    for (let i = 0; i < placements.length; i++) {
      for (let j = i + 1; j < placements.length; j++) {
        expect(rectsOverlap(
          { x: placements[i].x, y: placements[i].y, width: placements[i].width, height: placements[i].height },
          { x: placements[j].x, y: placements[j].y, width: placements[j].width, height: placements[j].height },
        )).toBe(false);
      }
    }
  });

  it('shrinks a tag wider than the viewport down to fit the margins', () => {
    const [p] = layoutOrderTags([tag(1, 100, 250, 400, 40)], vp(240, 600, 60, 500));
    expect(p.width).toBeLessThanOrEqual(240 - TAG_MARGIN * 2);
    expect(p.scale).toBeLessThan(1);
    expect(p.x).toBeGreaterThanOrEqual(TAG_MARGIN);
    expect(p.x + p.width).toBeLessThanOrEqual(240 - TAG_MARGIN);
  });

  it('clamps every tag between safeTop and safeBottom and preserves input order', () => {
    const placements = layoutOrderTags(
      [tag(7, 100, 220), tag(3, 110, 222), tag(5, 120, 224)],
      vp(600, 400, 70, 300),
    );
    expect(placements.map((p) => p.id)).toEqual([7, 3, 5]);
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i];
      expect(p.y).toBeGreaterThanOrEqual(70);
      expect(p.y + p.height).toBeLessThanOrEqual(300);
      for (let j = i + 1; j < placements.length; j++) {
        const q = placements[j];
        expect(rectsOverlap({ x: p.x, y: p.y, width: p.width, height: p.height }, { x: q.x, y: q.y, width: q.width, height: q.height })).toBe(false);
      }
    }
  });

  it('falls back to the full viewport when the safe area is inverted/too short (no overflow)', () => {
    // safeTop below safeBottom (HUD and cart overlap) and short viewport
    const inverted = layoutOrderTags([tag(1, 150, 150, 150, 42), tag(2, 160, 152, 150, 42)], vp(390, 200, 150, 60));
    for (const p of inverted) {
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y + p.height).toBeLessThanOrEqual(200);
    }
    expect(rectsOverlap(
      { x: inverted[0].x, y: inverted[0].y, width: inverted[0].width, height: inverted[0].height },
      { x: inverted[1].x, y: inverted[1].y, width: inverted[1].width, height: inverted[1].height },
    )).toBe(false);
  });

  it('shrinks below TAG_MIN_SCALE when the viewport cannot hold the minimum stack (stays on screen)', () => {
    const placements = layoutOrderTags([tag(1, 200, 200, 150, 42), tag(2, 205, 202, 150, 42)], vp(390, 60, 55, 5));
    expect(placements).toHaveLength(2);
    for (const p of placements) {
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y + p.height).toBeLessThanOrEqual(60);
      expect(p.scale).toBeLessThan(TAG_MIN_SCALE);
      expect(p.scale).toBeGreaterThan(0);
    }
    expect(rectsOverlap(
      { x: placements[0].x, y: placements[0].y, width: placements[0].width, height: placements[0].height },
      { x: placements[1].x, y: placements[1].y, width: placements[1].width, height: placements[1].height },
    )).toBe(false);
  });

  it('is deterministic for the same inputs and handles an empty list', () => {
    const input = [tag(2, 300, 300), tag(1, 310, 305)];
    expect(layoutOrderTags(input, vp(844, 390))).toEqual(layoutOrderTags(input, vp(844, 390)));
    expect(layoutOrderTags([], vp(844, 390))).toEqual([]);
  });
});
