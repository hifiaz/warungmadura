import { describe, expect, it } from 'vitest';
import {
  BASE_CUSTOMERS,
  BASE_PATIENCE,
  BASE_STOCKED,
  MAX_CUSTOMERS_PER_DAY,
  MAX_HEARTS,
  SAVE_KEY,
  SAVE_VERSION,
  SKUS,
  UPGRADES,
  buyUpgrade,
  cartTotal,
  clockLabel,
  customersPerDay,
  hasProgress,
  isDayComplete,
  isGameOver,
  itemPrice,
  loadSave,
  loseCustomer,
  migrateSave,
  newGame,
  nextDay,
  patienceMax,
  patiencePenalty,
  remainingCustomers,
  rollOrder,
  rupiah,
  sameItems,
  serializeSave,
  serveCart,
  skuById,
  stockedSkus,
  upgradeCost,
  writeSave,
  type SaveStorage,
} from '../src/core/game';

function memStorage(initial: Record<string, string> = {}): SaveStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

function seq(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

describe('catalog and SKUs', () => {
  it('has 10 distinct placeholder SKUs with positive prices', () => {
    expect(SKUS).toHaveLength(10);
    expect(new Set(SKUS.map((s) => s.id)).size).toBe(10);
    for (const s of SKUS) {
      expect(s.name.length).toBeGreaterThan(2);
      expect(s.price).toBeGreaterThan(0);
      expect(skuById(s.id)).toBe(s);
    }
    expect(skuById('nope')).toBeUndefined();
  });
});

describe('orders and cart matching', () => {
  it('rolls 1–2 distinct items from the stocked range', () => {
    const st = newGame();
    expect(rollOrder(seq([0.9, 0.0, 0.4]), st)).toEqual(['kopi', 'mie']);
    expect(rollOrder(seq([0.1, 0.0]), st)).toEqual(['kopi']);
    // low rng always picks distinct pool entries
    for (let i = 0; i < 20; i++) {
      const order = rollOrder(seq([0.9, 0.01, 0.01]), st);
      expect(order.length).toBeLessThanOrEqual(2);
      expect(new Set(order).size).toBe(order.length);
      expect(order.every((id) => skuById(id))).toBe(true);
    }
  });

  it('never orders SKUs above the current shelf capacity', () => {
    const st = newGame();
    const allowed = new Set(stockedSkus(st).map((s) => s.id));
    expect(allowed.size).toBe(BASE_STOCKED);
    for (let i = 0; i < 200; i++) {
      for (const id of rollOrder(() => Math.random(), st)) expect(allowed.has(id)).toBe(true);
    }
    // shelf upgrade unlocks two more SKUs per level up to all 10
    st.upgrades.shelf = 1;
    expect(stockedSkus(st)).toHaveLength(8);
    st.upgrades.shelf = 2;
    expect(stockedSkus(st)).toHaveLength(10);
  });

  it('compares carts as multisets (order-independent, duplicates matter)', () => {
    expect(sameItems(['mie', 'kopi'], ['kopi', 'mie'])).toBe(true);
    expect(sameItems(['kopi'], ['kopi', 'kopi'])).toBe(false);
    expect(sameItems(['kopi', 'kopi'], ['kopi', 'mie'])).toBe(false);
    expect(sameItems([], [])).toBe(true);
  });
});

describe('serving, payment, tips and patience penalties', () => {
  it('pays base price plus a tip for the correct order', () => {
    const st = newGame();
    const order = ['air', 'mie']; // 5000 + 3500 = 8500
    const res = serveCart(st, ['mie', 'air'], order);
    expect(res).toMatchObject({ ok: true, base: 8500, tip: 1000, payout: 9500, combo: 1, multiplier: 1 });
    expect(st.money).toBe(9500);
    expect(st.earnedToday).toBe(9500);
    expect(st.servedToday).toBe(1);
    expect(st.servedTotal).toBe(1);
    expect(st.day).toBe(1);
  });

  it('uses a smaller tip for one-item orders and applies the price upgrade', () => {
    const st = newGame();
    st.upgrades.price = 2; // +20%
    expect(itemPrice(skuById('kopi')!, st)).toBe(Math.round(3000 * 1.2));
    const res = serveCart(st, ['kopi'], ['kopi']);
    expect(res).toMatchObject({ ok: true, base: 3600, tip: 500, payout: 4100 });
    expect(cartTotal(['kopi', 'air'], st)).toBe(3600 + 6000);
  });

  it('rejects empty, missing and extra items without changing money or served counters', () => {
    const st = newGame();
    expect(serveCart(st, [], ['kopi'])).toEqual({ ok: false, reason: 'empty' });
    expect(serveCart(st, ['teh'], ['kopi'])).toEqual({ ok: false, reason: 'wrong' });
    expect(serveCart(st, ['kopi', 'teh'], ['kopi'])).toEqual({ ok: false, reason: 'wrong' });
    expect(serveCart(st, ['kopi'], ['kopi', 'teh'])).toEqual({ ok: false, reason: 'wrong' });
    expect(serveCart(st, ['kopi', 'kopi'], ['kopi', 'teh'])).toEqual({ ok: false, reason: 'wrong' });
    expect(st.money).toBe(0);
    expect(st.servedToday).toBe(0);
    expect(st.servedTotal).toBe(0);
  });

  it('scales patience with upgrades and penalises wrong/extra attempts', () => {
    const st = newGame();
    expect(patienceMax(st)).toBe(BASE_PATIENCE);
    expect(patiencePenalty(st)).toBe(Math.round(BASE_PATIENCE * 0.3));
    st.upgrades.patience = 3;
    expect(patienceMax(st)).toBe(BASE_PATIENCE + 18);
    expect(patiencePenalty(st)).toBe(Math.round(patienceMax(st) * 0.3));
  });
});

describe('hearts, day completion and game over', () => {
  it('loses exactly one heart per fleeing customer and ends the day after N customers', () => {
    const st = newGame();
    expect(customersPerDay(st)).toBe(BASE_CUSTOMERS);
    expect(remainingCustomers(st)).toBe(3);
    expect(isDayComplete(st)).toBe(false);

    serveCart(st, ['kopi'], ['kopi']);
    loseCustomer(st);
    expect(st.hearts).toBe(MAX_HEARTS - 1);
    expect(st.lostToday).toBe(1);
    expect(remainingCustomers(st)).toBe(1);

    serveCart(st, ['teh'], ['teh']);
    expect(isDayComplete(st)).toBe(true);
    expect(st.hearts).toBe(2);
    expect(isGameOver(st)).toBe(false);
  });

  it('clamps hearts at zero and flags game over after three lost customers', () => {
    const st = newGame();
    loseCustomer(st);
    loseCustomer(st);
    expect(st.hearts).toBe(1);
    expect(isGameOver(st)).toBe(false);
    loseCustomer(st);
    expect(st.hearts).toBe(0);
    expect(isGameOver(st)).toBe(true);
    loseCustomer(st);
    expect(st.hearts).toBe(0);
    expect(st.lostToday).toBe(4);
  });

  it('larger crowd upgrade adds customers per day (from the next day snapshot)', () => {
    const st = newGame();
    st.upgrades.customers = 2;
    expect(customersPerDay(st)).toBe(BASE_CUSTOMERS + 2);
    // the current day keeps its scheduled count; the next day uses the new total
    expect(remainingCustomers(st)).toBe(BASE_CUSTOMERS);
    nextDay(st);
    expect(st.dayCustomers).toBe(BASE_CUSTOMERS + 2);
    expect(remainingCustomers(st)).toBe(5);
  });

  it('buying the crowd upgrade on the summary screen keeps the day complete', () => {
    const st = newGame();
    for (let i = 0; i < BASE_CUSTOMERS; i++) serveCart(st, ['kopi'], ['kopi']);
    expect(isDayComplete(st)).toBe(true);
    st.money = 100000;
    expect(buyUpgrade(st, 'customers').ok).toBe(true);
    expect(customersPerDay(st)).toBe(BASE_CUSTOMERS + 1);
    expect(isDayComplete(st)).toBe(true); // day stays closed, no extra customer spawns
    expect(remainingCustomers(st)).toBe(0);
    // survives save/load at the summary screen
    const store = memStorage();
    writeSave(store, st);
    const loaded = loadSave(store)!;
    expect(loaded.dayCustomers).toBe(BASE_CUSTOMERS);
    expect(isDayComplete(loaded)).toBe(true);
    nextDay(loaded);
    expect(loaded.dayCustomers).toBe(BASE_CUSTOMERS + 1);
    expect(isDayComplete(loaded)).toBe(false);
  });
});

describe('upgrades and economy', () => {
  it('charges escalating costs, refuses when poor, refuses beyond max level', () => {
    const st = newGame();
    expect(buyUpgrade(st, 'shelf')).toEqual({ ok: false, reason: 'poor' });
    st.money = 100000;
    const c0 = upgradeCost('shelf', 0);
    expect(buyUpgrade(st, 'shelf')).toEqual({ ok: true, cost: c0, level: 1 });
    expect(st.money).toBe(100000 - c0);
    const c1 = upgradeCost('shelf', 1);
    expect(c1).toBeGreaterThan(c0);
    expect(buyUpgrade(st, 'shelf').ok).toBe(true);
    expect(st.upgrades.shelf).toBe(2);
    expect(buyUpgrade(st, 'shelf')).toEqual({ ok: false, reason: 'maxed' });
    expect(st.money).toBe(100000 - c0 - c1);
  });

  it('every upgrade has a sane cost ladder', () => {
    for (const u of UPGRADES) {
      expect(u.max).toBeGreaterThanOrEqual(1);
      expect(upgradeCost(u.id, 0)).toBe(u.baseCost);
      expect(upgradeCost(u.id, u.max)).toBeGreaterThan(upgradeCost(u.id, u.max - 1));
    }
  });
});

describe('next day, clock and persistence', () => {
  it('advances the day, resets daily counters and keeps wallet/upgrades/hearts', () => {
    const st = newGame();
    st.money = 50000;
    st.hearts = 2;
    st.servedTotal = 4;
    st.earnedToday = 21000;
    st.clock = 123;
    serveCart(st, ['kopi'], ['kopi']);
    loseCustomer(st);
    nextDay(st);
    expect(st.day).toBe(2);
    expect(st.bestDay).toBe(2);
    expect(st.money).toBe(50000 + 3500);
    expect(st.earnedToday).toBe(0);
    expect(st.servedToday).toBe(0);
    expect(st.lostToday).toBe(0);
    expect(st.servedTotal).toBe(5);
    expect(st.hearts).toBe(1);
    expect(st.clock).toBe(0);
  });

  it('formats the 24h warung clock from 18:00', () => {
    expect(clockLabel(0)).toBe('18:00');
    expect(clockLabel(60)).toBe('18:01');
    expect(clockLabel(360 * 60)).toBe('00:00');
  });

  it('formats rupiah with the id-ID locale', () => {
    expect(rupiah(9500)).toBe('Rp9.500');
    expect(rupiah(NaN)).toBe('Rp0');
  });

  it('saves and loads through a storage adapter and round-trips the state', () => {
    const store = memStorage();
    const st = newGame();
    st.money = 42300;
    st.day = 3;
    st.bestDay = 3;
    st.upgrades.price = 2;
    st.servedTotal = 7;
    expect(loadSave(store)).toBeNull();
    writeSave(store, st);
    expect(store.data[SAVE_KEY]).toBeTruthy();
    const loaded = loadSave(store)!;
    expect(loaded).toEqual(st);
    expect(loaded.version).toBe(SAVE_VERSION);
    expect(hasProgress(loaded)).toBe(true);
    expect(hasProgress(newGame())).toBe(false);
  });

  it('migrates old/missing fields, clamps bad numbers and survives corrupt or unknown payloads', () => {
    // v0-like payload with only a few fields
    const old = migrateSave({ version: 0, money: '15000', day: 4, hearts: 9, upgrades: { shelf: 9, price: -3 }, bogus: true });
    expect(old.version).toBe(SAVE_VERSION);
    expect(old.money).toBe(15000);
    expect(old.day).toBe(4);
    expect(old.bestDay).toBe(4);
    expect(old.hearts).toBe(MAX_HEARTS);
    expect(old.upgrades.shelf).toBe(2);
    expect(old.upgrades.price).toBe(0);
    expect(old.upgrades.customers).toBe(0);
    expect(old.servedTotal).toBe(0);
    // corrupt payloads fall back to a fresh valid state
    for (const bad of [null, undefined, 42, 'x', [], { money: 'abc', day: -5, hearts: 'oops' }]) {
      const s = migrateSave(bad);
      expect(s.version).toBe(SAVE_VERSION);
      expect(s.day).toBeGreaterThanOrEqual(1);
      expect(s.money).toBe(0);
      expect(Number.isFinite(s.hearts)).toBe(true);
      expect(s.upgrades).toEqual({ shelf: 0, customers: 0, patience: 0, price: 0 });
    }
    // invalid JSON in storage is ignored, valid JSON is repaired
    const store = memStorage({ [SAVE_KEY]: '{not json' });
    expect(loadSave(store)).toBeNull();
    store.setItem(SAVE_KEY, JSON.stringify({ money: 5000, day: '2', hearts: 1 }));
    expect(loadSave(store)).toMatchObject({ money: 5000, day: 2, hearts: 1, version: SAVE_VERSION });
    // serialize always writes the current schema version
    expect(JSON.parse(serializeSave(newGame())).version).toBe(SAVE_VERSION);
  });
});

describe('dayCustomers clamp (corrupt saves cannot soft-lock the day)', () => {
  it('clamps dayCustomers to 1..MAX_CUSTOMERS_PER_DAY', () => {
    expect(MAX_CUSTOMERS_PER_DAY).toBe(6);
    expect(migrateSave({ dayCustomers: 999 }).dayCustomers).toBe(6);
    expect(migrateSave({ dayCustomers: 999, upgrades: { customers: 0 } }).dayCustomers).toBe(6);
    expect(migrateSave({ dayCustomers: 1e9 }).dayCustomers).toBe(MAX_CUSTOMERS_PER_DAY);
    expect(migrateSave({ dayCustomers: 0 }).dayCustomers).toBe(1);
    expect(migrateSave({ dayCustomers: -8 }).dayCustomers).toBe(1);
    expect(migrateSave({ dayCustomers: 4, upgrades: { customers: 1 } }).dayCustomers).toBe(4);
    expect(migrateSave({ dayCustomers: '5' }).dayCustomers).toBe(5);
    // a corrupt giant value still allows the day to complete once served
    const s = migrateSave({ dayCustomers: 999, servedToday: 0 });
    expect(isDayComplete(s)).toBe(false);
    s.servedToday = MAX_CUSTOMERS_PER_DAY;
    expect(isDayComplete(s)).toBe(true);
  });
});

describe('edge inputs and legacy migration', () => {
  it('clockLabel guards non-finite and negative values', () => {
    expect(clockLabel(0)).toBe('18:00');
    expect(clockLabel(NaN)).toBe('18:00');
    expect(clockLabel(Infinity)).toBe('18:00');
    expect(clockLabel(-Infinity)).toBe('18:00');
    expect(clockLabel(-50)).toBe('18:00');
    expect(clockLabel(60)).toBe('18:01');
    expect(clockLabel(3600)).toBe('19:00');
  });

  it('migrateSave repairs non-finite clock and fills missing dayCustomers', () => {
    const bad = migrateSave({ clock: 'oops', day: 2, servedToday: 1, upgrades: { customers: 1, shelf: 99 } });
    expect(bad.clock).toBe(0);
    expect(bad.day).toBe(2);
    expect(bad.upgrades.shelf).toBe(2);
    expect(bad.dayCustomers).toBe(BASE_CUSTOMERS + 1);
    expect(migrateSave({ clock: Infinity }).clock).toBe(0);
    expect(migrateSave({ clock: NaN }).clock).toBe(0);
    expect(migrateSave({ dayCustomers: 4, servedToday: 1 }).dayCustomers).toBe(4);
    expect(migrateSave({ dayCustomers: -3 }).dayCustomers).toBe(1);
  });

  it('hearts 0/negative saves load as game over', () => {
    expect(isGameOver(migrateSave({ hearts: 0 }))).toBe(true);
    expect(isGameOver(migrateSave({ hearts: -5 }))).toBe(true);
    expect(migrateSave({ hearts: -5 }).hearts).toBe(0);
    expect(isGameOver(migrateSave({ hearts: 99 }))).toBe(false);
    expect(migrateSave({ hearts: 99 }).hearts).toBe(MAX_HEARTS);
  });
});
