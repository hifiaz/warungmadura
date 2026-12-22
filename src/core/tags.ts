/**
 * Warung Madura 3D — pure layout helper for the HTML order tags above customers
 * (no THREE / DOM imports). Tags are queued vertically so they never overlap each
 * other, stay clear of the HUD (pills/hint) and the cart, and shrink when a tag
 * is wider than the viewport or when the vertical stack runs out of room.
 */

export interface TagAnchor {
  id: number;
  /** projected head position on screen (px) */
  anchorX: number;
  anchorY: number;
  /** natural (unscaled) tag size in px */
  width: number;
  height: number;
}

export interface TagViewport {
  width: number;
  height: number;
  /** top edge of the safe area (below HUD pills + hint) */
  safeTop: number;
  /** bottom edge of the safe area (above the cart) */
  safeBottom: number;
}

export interface TagPlacement {
  id: number;
  /** top-left corner in viewport px */
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}

/** minimum edge distance from the viewport (px) */
export const TAG_MARGIN = 6;
/** distance between the head anchor and the tag bottom, and between stacked tags (px) */
export const TAG_GAP = 6;
/** horizontal padding before two tags are considered overlapping (px) */
export const TAG_PAD = 4;
/** tags never shrink below this scale */
export const TAG_MIN_SCALE = 0.72;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  pad = 0,
): boolean {
  return a.x < b.x + b.width + pad && a.x + a.width + pad > b.x && a.y < b.y + b.height + pad && a.y + a.height + pad > b.y;
}

export function layoutOrderTags(tags: TagAnchor[], viewport: TagViewport): TagPlacement[] {
  const vw = Math.max(1, viewport.width);
  const vh = Math.max(1, viewport.height);
  const safeTop = clamp(viewport.safeTop, 0, vh);
  const safeBottom = Math.max(clamp(viewport.safeBottom, 0, vh), safeTop);
  // Degenerate safe area (HUD and cart overlap / viewport very short): fall
  // back to the full viewport so tags stay on screen instead of overflowing.
  let areaTop = safeTop;
  let areaBottom = safeBottom;
  if (areaBottom - areaTop < 40) {
    areaTop = 0;
    areaBottom = vh;
  }
  const maxWidth = Math.max(40, vw - TAG_MARGIN * 2);

  interface Item {
    idx: number;
    tag: TagAnchor;
    scale: number;
    width: number;
    height: number;
    x: number;
    y: number;
  }

  const items: Item[] = tags.map((tag, idx) => {
    const scale = Math.min(1, maxWidth / Math.max(1, tag.width));
    return {
      idx,
      tag,
      scale,
      width: Math.max(1, tag.width * scale),
      height: Math.max(1, tag.height * scale),
      x: TAG_MARGIN,
      y: 0,
    };
  });
  if (!items.length) return [];

  const placeX = (it: Item): void => {
    it.x = clamp(it.tag.anchorX - it.width / 2, TAG_MARGIN, Math.max(TAG_MARGIN, vw - TAG_MARGIN - it.width));
  };

  // Lower tags (larger anchorY, closer to the camera) are placed first so tags
  // higher on screen queue above them in a vertical stack.
  const order = [...items].sort((a, b) => b.tag.anchorY - a.tag.anchorY || a.tag.id - b.tag.id);
  const placed: Item[] = [];
  for (const it of order) {
    placeX(it);
    let bottom = Math.min(it.tag.anchorY - TAG_GAP, areaBottom);
    let top = bottom - it.height;
    for (let pass = 0; pass <= placed.length; pass++) {
      let moved = false;
      for (const p of placed) {
        if (
          rectsOverlap(
            { x: it.x, y: top, width: it.width, height: it.height },
            { x: p.x, y: p.y, width: p.width, height: p.height },
            TAG_PAD,
          )
        ) {
          bottom = Math.min(bottom, p.y - TAG_GAP);
          top = bottom - it.height;
          moved = true;
        }
      }
      if (!moved) break;
    }
    it.y = top;
    placed.push(it);
  }

  // Stack ran under the HUD (pills/hint): shift the whole stack down together.
  const minTop = Math.min(...items.map((it) => it.y));
  if (minTop < areaTop) {
    const shift = areaTop - minTop;
    for (const it of items) it.y += shift;
  }

  // Still too tall for the area between HUD and cart: shrink the stack to fit
  // (uniform scale around each tag centre, keeping the vertical order/gaps).
  const maxBottom = Math.max(...items.map((it) => it.y + it.height));
  const avail = areaBottom - areaTop;
  if (maxBottom > areaBottom && avail > 0) {
    // Fit the whole stack into the available area even when that needs a scale
    // below TAG_MIN_SCALE (tags overflowed before on very short viewports).
    const f = clamp(avail / Math.max(1, maxBottom - areaTop), 0.05, 1);
    for (const it of items) {
      const cx = it.x + it.width / 2;
      it.scale *= f;
      it.width *= f;
      it.height *= f;
      it.y = areaTop + (it.y - areaTop) * f;
      it.x = clamp(cx - it.width / 2, TAG_MARGIN, Math.max(TAG_MARGIN, vw - TAG_MARGIN - it.width));
    }
  }
  // Hard clamp inside the viewport (guards against rounding / zero-height items).
  for (const it of items) {
    it.y = clamp(it.y, areaTop, Math.max(areaTop, areaBottom - it.height));
  }

  return items.map((it) => ({
    id: it.tag.id,
    x: Math.round(it.x),
    y: Math.round(it.y),
    width: Math.round(it.width),
    height: Math.round(it.height),
    scale: Math.round(it.scale * 1000) / 1000,
  }));
}
