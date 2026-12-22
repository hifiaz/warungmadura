/**
 * Pure cart / order-matching helpers for the forgiving serve flow.
 * Mismatches never mutate the cart or patience on their own: the UI disables
 * SERAHKAN, explains what is missing/extra and the player fixes the cart.
 */
export interface ServeDiff {
  ok: boolean;
  missing: string[];
  extra: string[];
}

function counts(ids: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const id of ids) m.set(id, (m.get(id) ?? 0) + 1);
  return m;
}

function expand(map: Map<string, number>): string[] {
  const out: string[] = [];
  for (const [id, n] of map) for (let i = 0; i < n; i++) out.push(id);
  return out;
}

/** Multiset difference between the cart and a customer order. */
export function serveDiff(cart: string[], order: string[]): ServeDiff {
  const have = counts(cart);
  const want = counts(order);
  const missing: string[] = [];
  const extra: string[] = [];
  for (const [id, n] of want) {
    const diff = n - (have.get(id) ?? 0);
    for (let i = 0; i < diff; i++) missing.push(id);
  }
  for (const [id, n] of have) {
    const diff = n - (want.get(id) ?? 0);
    for (let i = 0; i < diff; i++) extra.push(id);
  }
  return { ok: missing.length === 0 && extra.length === 0, missing, extra };
}

/** Human-readable mismatch line, e.g. "Kurang: Mie Instan · Lebih: Teh Celup". */
export function serveDiffText(diff: ServeDiff, nameOf: (id: string) => string = (id) => id): string {
  if (diff.ok) return 'Cocok dengan pesanan';
  const parts: string[] = [];
  if (diff.missing.length) parts.push(`Kurang: ${diff.missing.map(nameOf).join(', ')}`);
  if (diff.extra.length) parts.push(`Lebih: ${diff.extra.map(nameOf).join(', ')}`);
  return parts.join(' · ');
}

export type AddToCartReason = 'full' | 'enough';

export interface AddToCartResult {
  ok: boolean;
  reason?: AddToCartReason;
  cart: string[];
}

/**
 * Add one product to the cart with anti-duplicate protection:
 *  - never more copies of a SKU than the target order asks for (or 1 when no target),
 *  - hard cap maxSize items per cart.
 * Returns a new array; does not mutate the input.
 */
export function addToCart(cart: string[], id: string, order?: string[] | null, maxSize = 3): AddToCartResult {
  const have = cart.filter((x) => x === id).length;
  const orderedCount = order ? order.filter((x) => x === id).length : 0;
  const limit = Math.max(1, orderedCount);
  if (have >= limit) return { ok: false, reason: 'enough', cart: [...cart] };
  if (cart.length >= maxSize) return { ok: false, reason: 'full', cart: [...cart] };
  return { ok: true, cart: [...cart, id] };
}

/** Items already taken for the tag checklist (multiset intersection, in order). */
export function takenFrom(cart: string[], order: string[]): string[] {
  const have = counts(cart);
  const out: string[] = [];
  for (const id of order) {
    const n = have.get(id) ?? 0;
    if (n > 0) {
      have.set(id, n - 1);
      out.push(id);
    }
  }
  return out;
}
