/**
 * Pure screen-space picking helpers for product anchors.
 * Priority (see docs/PLAN-3D.md):
 *  1. direct raycast onto a visible + stocked product mesh (handled in scene.ts)
 *  2. nearest anchor among products the selected customer actually ORDERED (large tolerance)
 *  3. nearest anchor among any other stocked product (normal tolerance)
 * Locked (not stocked) products are never candidates.
 */
export interface AnchorPoint {
  id: string;
  x: number;
  y: number;
  visible: boolean;
}

export interface AnchorPickOptions {
  /** SKUs still stocked at the current shelf level */
  stocked: string[];
  /** SKUs the selected customer ordered (priority candidates) */
  ordered?: string[];
  /** generous radius for ordered items */
  orderedRadius: number;
  /** normal tolerance for any other stocked product */
  anchorRadius: number;
}

export interface AnchorPick {
  id: string;
  via: 'ordered' | 'anchor';
  distance: number;
}

function pickable(points: AnchorPoint[], stocked: Set<string>): AnchorPoint[] {
  return points.filter((p) => p.visible && stocked.has(p.id));
}

export function nearestAnchor(points: AnchorPoint[], x: number, y: number, radius: number): AnchorPick | null {
  let best: AnchorPick | null = null;
  for (const p of points) {
    if (!p.visible) continue;
    const d = Math.hypot(p.x - x, p.y - y);
    if (d <= radius && (!best || d < best.distance)) best = { id: p.id, via: 'anchor', distance: d };
  }
  return best;
}

/**
 * Pick a product from projected anchors after a raycast miss.
 * Ordered products win over other stocked products even when the other one's
 * anchor is slightly closer; radius gates both tiers.
 */
export function pickAnchorCandidate(points: AnchorPoint[], x: number, y: number, opts: AnchorPickOptions): AnchorPick | null {
  const stocked = new Set(opts.stocked);
  const list = pickable(points, stocked);
  const orderedSet = new Set(opts.ordered ?? []);
  const orderedList = list.filter((p) => orderedSet.has(p.id));
  const first = nearestAnchor(orderedList, x, y, opts.orderedRadius);
  if (first) return { ...first, via: 'ordered' };
  return nearestAnchor(list, x, y, opts.anchorRadius);
}

/** Minimum pairwise distance between visible+stocked anchors (Infinity when fewer than 2). */
export function minAnchorSpacing(points: AnchorPoint[], stocked?: string[]): number {
  const allowed = stocked ? new Set(stocked) : null;
  const list = points.filter((p) => p.visible && (!allowed || allowed.has(p.id)));
  let min = Infinity;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      min = Math.min(min, Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y));
    }
  }
  return min;
}

/**
 * Should a screen-space tap be treated as "on a product anchor" when the direct
 * mesh raycast missed? Ordered anchors have priority within a wider radius.
 */
export function anchorRadii(w: number, h: number): { orderedRadius: number; anchorRadius: number } {
  const min = Math.min(w, h);
  return {
    orderedRadius: Math.max(34, min * 0.10),
    anchorRadius: Math.max(24, min * 0.065),
  };
}
