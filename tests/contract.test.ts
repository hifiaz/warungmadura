import { describe, expect, it } from 'vitest';
import {
  KIT_BASE_NODES,
  KIT_REQUIRED_NODES,
  isEffectivelyVisible,
  missingKitNodes,
  type VisibleNode,
} from '../src/core/contract';
import { SKUS } from '../src/core/game';

const node = (visible: boolean, parent: VisibleNode | null = null): VisibleNode => ({ visible, parent });

describe('asset contract v2 manifest validation', () => {
  it('requires every base node plus one product_<skuId> per canonical SKU', () => {
    expect(KIT_REQUIRED_NODES).toHaveLength(KIT_BASE_NODES.length + SKUS.length);
    for (const sku of SKUS) expect(KIT_REQUIRED_NODES).toContain(`product_${sku.id}`);
    for (const name of ['floor', 'wall_front', 'door', 'counter', 'register', 'cooler', 'neon_sign', 'sign_warung', 'shelf_back_3', 'shelf_side_2', 'bulb_3']) {
      expect(KIT_REQUIRED_NODES).toContain(name);
    }
  });

  it('accepts a complete manifest and lists exactly the missing nodes otherwise', () => {
    expect(missingKitNodes([...KIT_REQUIRED_NODES].reverse())).toEqual([]);
    const partial = [...KIT_BASE_NODES, 'product_kopi', 'product_mie', 'product_snack', 'product_susu', 'product_kaleng', 'product_side_a'];
    expect(missingKitNodes(partial)).toEqual(['product_teh', 'product_air', 'product_roti', 'product_sabun', 'product_rokok']);
    expect(missingKitNodes([])).toHaveLength(KIT_REQUIRED_NODES.length);
  });

  it('missingKitNodes accepts any iterable of node names', () => {
    const names = new Set<string>(KIT_REQUIRED_NODES.filter((n) => n !== 'door'));
    expect(missingKitNodes(names)).toEqual(['door']);
  });
});

describe('effective visibility helper (picking)', () => {
  it('is true only when the node and every ancestor are visible', () => {
    const root = node(true);
    const mid = node(true, root);
    const leaf = node(true, mid);
    expect(isEffectivelyVisible(leaf)).toBe(true);
    root.visible = false;
    expect(isEffectivelyVisible(leaf)).toBe(false);
    root.visible = true;
    mid.visible = false;
    expect(isEffectivelyVisible(leaf)).toBe(false);
    mid.visible = true;
    leaf.visible = false;
    expect(isEffectivelyVisible(leaf)).toBe(false);
  });

  it('returns false for null/undefined roots', () => {
    expect(isEffectivelyVisible(null)).toBe(false);
    expect(isEffectivelyVisible(undefined)).toBe(false);
    expect(isEffectivelyVisible(node(true))).toBe(true);
    expect(isEffectivelyVisible(node(false))).toBe(false);
  });
});
