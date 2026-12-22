import { SKUS } from './game';

/** Asset contract v2 — base nodes that must exist in kit.glb before the kit is mounted. */
export const KIT_BASE_NODES = [
  'floor',
  'ceiling',
  'wall_back',
  'wall_front',
  'wall_left',
  'wall_right',
  'door',
  'counter',
  'register',
  'cooler',
  'neon_sign',
  'sign_warung',
  'bulb_1',
  'bulb_2',
  'bulb_3',
  'shelf_back_1',
  'shelf_back_2',
  'shelf_back_3',
  'shelf_side_1',
  'shelf_side_2',
] as const;

/** Every required node, including one `product_<skuId>` node per canonical SKU. */
export const KIT_REQUIRED_NODES: readonly string[] = [
  ...KIT_BASE_NODES,
  ...SKUS.map((s) => `product_${s.id}`),
];

/** Returns the required nodes missing from the given GLB node names (empty = complete). */
export function missingKitNodes(nodeNames: Iterable<string>): string[] {
  const have = new Set(nodeNames);
  return KIT_REQUIRED_NODES.filter((name) => !have.has(name));
}

/** Minimal shape of a scene-graph node needed to resolve effective visibility. */
export interface VisibleNode {
  visible: boolean;
  parent: VisibleNode | null;
}

/**
 * True only when the node and every ancestor up to the root are visible.
 * THREE.Raycaster ignores `visible`, so picking must filter hits with this.
 */
export function isEffectivelyVisible(node: VisibleNode | null | undefined): boolean {
  let cur: VisibleNode | null | undefined = node;
  if (!cur) return false;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}
