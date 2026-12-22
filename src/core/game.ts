/**
 * Warung Madura 3D — pure game rules (no THREE / DOM imports).
 * Loop: customer arrives with a 1–2 item order → tap items on the shelves → tap
 * the customer (or SERAHKAN) → correct order pays + tip, wrong/extra costs
 * patience → patience runs out (or customer flees) costs one heart. After
 * N customers the day ends with money + upgrade shop; 3 hearts lost = game over.
 */
export const SAVE_VERSION = 3;
export const SAVE_KEY = 'warungmadura3d.save';
export const MAX_HEARTS = 3;
export const START_MONEY = 0;

export type SkuShape = 'box' | 'can' | 'bottle' | 'pack';

export interface Sku {
  id: string;
  name: string;
  /** base price in rupiah before the price-label upgrade */
  price: number;
  color: number;
  shape: SkuShape;
}

/** 10 placeholder SKUs (fictional / generic labels, no real brands). */
export const SKUS: Sku[] = [
  { id: 'kopi', name: 'Kopi Sachet', price: 3000, color: 0x7a4a2a, shape: 'pack' },
  { id: 'teh', name: 'Teh Celup', price: 4000, color: 0x3f7d3a, shape: 'box' },
  { id: 'air', name: 'Air Mineral', price: 5000, color: 0x9fd8f0, shape: 'bottle' },
  { id: 'mie', name: 'Mie Instan', price: 3500, color: 0xe0622a, shape: 'pack' },
  { id: 'snack', name: 'Keripik', price: 6000, color: 0xf0c040, shape: 'pack' },
  { id: 'roti', name: 'Roti Manis', price: 5000, color: 0xd9a066, shape: 'box' },
  { id: 'susu', name: 'Susu Kental', price: 8000, color: 0xe8e4d8, shape: 'can' },
  { id: 'kaleng', name: 'Minuman Kaleng', price: 9000, color: 0xd9363e, shape: 'can' },
  { id: 'sabun', name: 'Sabun Mandi', price: 7000, color: 0x5ab6e8, shape: 'box' },
  { id: 'rokok', name: 'Rokok Ketengan', price: 6000, color: 0xd8d2c4, shape: 'pack' },
];

export function skuById(id: string): Sku | undefined {
  return SKUS.find((s) => s.id === id);
}

export type UpgradeId = 'shelf' | 'customers' | 'patience' | 'price';

// ------------------------------------------------------------------ customer types
export type CustomerType = 'biasa' | 'buru' | 'royal';

export interface CustomerTypeDef {
  id: CustomerType;
  label: string;
  emoji: string;
  /** patience multiplier on patienceMax(state) */
  patienceMult: number;
  /** tip multiplier inside tipFor() */
  tipMult: number;
  minItems: number;
  maxItems: number;
  /** walk speed multiplier (in/out) */
  walkMult: number;
}

export const CUSTOMER_TYPE_DEFS: Record<CustomerType, CustomerTypeDef> = {
  biasa: { id: 'biasa', label: 'Biasa', emoji: '🙂', patienceMult: 1, tipMult: 1, minItems: 1, maxItems: 2, walkMult: 1 },
  buru: { id: 'buru', label: 'Buru-buru', emoji: '⚡', patienceMult: 0.65, tipMult: 1.5, minItems: 1, maxItems: 1, walkMult: 1.35 },
  royal: { id: 'royal', label: 'Pelanggan Besar', emoji: '👑', patienceMult: 1.3, tipMult: 1.8, minItems: 2, maxItems: 3, walkMult: 0.8 },
};
export const CUSTOMER_TYPES: CustomerType[] = ['biasa', 'buru', 'royal'];

export function customerTypeDef(type: CustomerType): CustomerTypeDef {
  return CUSTOMER_TYPE_DEFS[type] ?? CUSTOMER_TYPE_DEFS.biasa;
}

/**
 * Balanced deterministic roll from the shared RNG:
 * normal → 60% biasa / 20% buru / 20% royal; during rush → 35% biasa / 45% buru / 20% royal.
 */
export function rollCustomerType(rng: () => number, rush = false): CustomerType {
  const r = rng();
  if (rush) return r < 0.45 ? 'buru' : r < 0.8 ? 'biasa' : 'royal';
  return r < 0.2 ? 'buru' : r < 0.8 ? 'biasa' : 'royal';
}

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  desc: string;
  max: number;
  baseCost: number;
  step: number;
}

export const UPGRADES: UpgradeDef[] = [
  { id: 'shelf', name: 'Rak Lebih Luas', desc: '+2 jenis barang di rak (6 → 10)', max: 2, baseCost: 15000, step: 10000 },
  { id: 'customers', name: 'Jam Ramai', desc: '+1 pelanggan per hari', max: 3, baseCost: 20000, step: 15000 },
  { id: 'patience', name: 'Kopi Gratis', desc: 'Pelanggan lebih sabar +6 detik', max: 3, baseCost: 12000, step: 10000 },
  { id: 'price', name: 'Label Harga', desc: 'Harga jual +10%', max: 3, baseCost: 25000, step: 20000 },
];

export type Upgrades = Record<UpgradeId, number>;

export interface GameState {
  version: number;
  money: number;
  hearts: number;
  day: number;
  /** seconds elapsed this day (drives the HUD clock) */
  clock: number;
  servedToday: number;
  lostToday: number;
  /** total customers scheduled for the current day (snapshot, so summary upgrades don't reopen the day) */
  dayCustomers: number;
  servedTotal: number;
  earnedToday: number;
  bestDay: number;
  upgrades: Upgrades;
  /** first-run tutorial already shown/completed (migrated from older saves as false) */
  tutorialSeen: boolean;
  /** consecutive correct serves (0 = no streak, 1 = first in a row) */
  combo: number;
  /** best streak reached today (summary) */
  maxComboToday: number;
  /** score earned today (reset each day) */
  dailyScore: number;
  /** highest daily score ever reached on this save */
  bestScore: number;
}

export const BASE_STOCKED = 6;
export const BASE_CUSTOMERS = 3;
/** Highest possible dayCustomers (base + max 'customers' upgrade level). */
export const MAX_CUSTOMERS_PER_DAY = BASE_CUSTOMERS + (UPGRADES.find((u) => u.id === 'customers')?.max ?? 0);
export const BASE_PATIENCE = 18; // seconds
export const TIP_BASE = 500;
export const TIP_LARGE_ORDER = 500;
/** Speed tip weight: fraction of remaining patience that adds up to 60% of TIP_BASE. */
export const TIP_SPEED_BONUS = 0.6;
/** Combo multiplier ladder by streak length (max x3). */
export const COMBO_LADDER: readonly number[] = [1, 1.25, 1.5, 2, 2.5, 3];
export const MAX_COMBO_MULT = 3;
export const SCORE_BASE = 100;
export const SCORE_COMBO_STEP = 50;
export const SCORE_SPEED_MAX = 80;

export function newGame(preservedBestDay = 0, tutorialSeen = false, preservedBestScore = 0): GameState {
  return {
    version: SAVE_VERSION,
    money: START_MONEY,
    hearts: MAX_HEARTS,
    day: 1,
    clock: 0,
    servedToday: 0,
    lostToday: 0,
    dayCustomers: BASE_CUSTOMERS,
    servedTotal: 0,
    earnedToday: 0,
    bestDay: Math.max(1, Math.floor(preservedBestDay) || 0),
    upgrades: { shelf: 0, customers: 0, patience: 0, price: 0 },
    tutorialSeen: tutorialSeen === true,
    combo: 0,
    maxComboToday: 0,
    dailyScore: 0,
    bestScore: Math.max(0, Math.floor(preservedBestScore) || 0),
  };
}

/** Mark the 3-step onboarding as seen (shown once per save). */
export function markTutorialSeen(state: GameState): void {
  state.tutorialSeen = true;
}

// ------------------------------------------------------------------ upgrades

export function upgradeDef(id: UpgradeId): UpgradeDef {
  return UPGRADES.find((u) => u.id === id)!;
}

export function upgradeCost(id: UpgradeId, level: number): number {
  const def = upgradeDef(id);
  return def.baseCost + def.step * Math.max(0, Math.min(def.max, level));
}

export type BuyResult = { ok: true; cost: number; level: number } | { ok: false; reason: 'maxed' | 'poor' };

export function buyUpgrade(state: GameState, id: UpgradeId): BuyResult {
  const def = upgradeDef(id);
  const level = state.upgrades[id] ?? 0;
  if (level >= def.max) return { ok: false, reason: 'maxed' };
  const cost = upgradeCost(id, level);
  if (state.money < cost) return { ok: false, reason: 'poor' };
  state.money -= cost;
  state.upgrades[id] = level + 1;
  return { ok: true, cost, level: level + 1 };
}

/** Number of SKU types that are stocked/orderable at the current shelf level. */
export function stockedSkus(state: GameState): Sku[] {
  const n = Math.min(SKUS.length, BASE_STOCKED + (state.upgrades.shelf ?? 0) * 2);
  return SKUS.slice(0, n);
}

export function customersPerDay(state: GameState): number {
  return BASE_CUSTOMERS + (state.upgrades.customers ?? 0);
}

export function patienceMax(state: GameState, type: CustomerType = 'biasa'): number {
  const base = BASE_PATIENCE + (state.upgrades.patience ?? 0) * 6;
  return Math.max(1, Math.round(base * customerTypeDef(type).patienceMult));
}

export function patiencePenalty(state: GameState): number {
  return Math.max(3, Math.round(patienceMax(state) * 0.3));
}

export function itemPrice(sku: Sku, state: GameState): number {
  const mult = 1 + (state.upgrades.price ?? 0) * 0.1;
  return Math.round(sku.price * mult);
}

export function cartTotal(cart: string[], state: GameState): number {
  return cart.reduce((sum, id) => sum + itemPrice(skuById(id) ?? SKUS[0], state), 0);
}

// ------------------------------------------------------------------ orders

/** Roll a distinct-SKU order sized by customer type (biasa 1–2, buru 1, royal 2–3). */
export function rollOrder(rng: () => number, state: GameState, type: CustomerType = 'biasa'): string[] {
  const pool = stockedSkus(state).map((s) => s.id);
  const def = customerTypeDef(type);
  let want: number;
  if (def.minItems === def.maxItems) want = def.minItems;
  else if (type === 'biasa') want = rng() < 0.55 ? 1 : 2;
  else want = def.minItems + (rng() < 0.5 ? 0 : 1);
  const count = Math.max(def.minItems, Math.min(def.maxItems, want, pool.length));
  const out: string[] = [];
  while (out.length < count && pool.length) {
    const i = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
    out.push(pool.splice(i, 1)[0]);
  }
  return out;
}

/** True when the cart contains exactly the ordered items (multiset equality). */
export function sameItems(cart: string[], order: string[]): boolean {
  if (cart.length !== order.length) return false;
  const a = [...cart].sort();
  const b = [...order].sort();
  return a.every((v, i) => v === b[i]);
}

// ------------------------------------------------------------------ juice: combo, speed tip, score

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

/** Combo multiplier for a streak length (1st serve x1, 2nd x1.25 … capped at x3). */
export function comboMultiplier(streak: number): number {
  const n = Number.isFinite(streak) ? Math.max(1, Math.floor(streak)) : 1;
  return COMBO_LADDER[Math.min(COMBO_LADDER.length - 1, n - 1)] ?? MAX_COMBO_MULT;
}

/** Round to the nearest 500 rupiah (tips stay on tidy denominations). */
export function round500(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.round(v / 500) * 500;
}

/**
 * Tip for a correct serve: TIP_BASE * (1 + TIP_SPEED_BONUS * remaining patience fraction) * combo,
 * rounded to 500; a 2-item order still adds TIP_LARGE_ORDER on top. Item prices are untouched.
 */
export function tipFor(patienceFrac: number, comboMult: number, itemCount: number, tipMult = 1): number {
  const frac = clamp01(patienceFrac);
  const mult = Number.isFinite(comboMult) ? Math.max(1, Math.min(MAX_COMBO_MULT, comboMult)) : 1;
  const typeMult = Number.isFinite(tipMult) && tipMult > 0 ? tipMult : 1;
  const speed = TIP_BASE * (1 + TIP_SPEED_BONUS * frac) * mult * typeMult;
  return Math.max(0, round500(speed)) + (itemCount >= 2 ? TIP_LARGE_ORDER : 0);
}

/** Points for one served customer: 100 + 50*(combo-1) + round(80 * remaining patience fraction). */
export function scoreFor(streak: number, patienceFrac: number): number {
  const level = Number.isFinite(streak) ? Math.max(1, Math.floor(streak)) : 1;
  return SCORE_BASE + SCORE_COMBO_STEP * (level - 1) + Math.round(SCORE_SPEED_MAX * clamp01(patienceFrac));
}

/** Break the streak: mismatch or a fleeing customer returns the combo to x1. */
export function resetCombo(state: GameState): void {
  state.combo = 0;
}

export interface ServeOptions {
  /** remaining patience / max patience at the moment of serving (0..1); default 0 */
  patienceFrac?: number;
  /** customer type (tip multiplier); default 'biasa' */
  type?: CustomerType;
}

export type ServeResult =
  | {
      ok: true;
      base: number;
      tip: number;
      payout: number;
      combo: number;
      multiplier: number;
      score: number;
      dailyScore: number;
    }
  | { ok: false; reason: 'empty' | 'wrong' };

/** Hand the cart to a customer. Mutates state on success only. */
export function serveCart(state: GameState, cart: string[], order: string[], opts: ServeOptions = {}): ServeResult {
  if (!cart.length) return { ok: false, reason: 'empty' };
  if (!sameItems(cart, order)) return { ok: false, reason: 'wrong' };
  const frac = clamp01(opts.patienceFrac ?? 0);
  const streak = Math.max(0, state.combo) + 1;
  const multiplier = comboMultiplier(streak);
  const base = cartTotal(cart, state);
  const tip = tipFor(frac, multiplier, order.length, customerTypeDef(opts.type ?? 'biasa').tipMult);
  const payout = base + tip;
  const score = scoreFor(streak, frac);
  state.money += payout;
  state.earnedToday += payout;
  state.servedToday += 1;
  state.servedTotal += 1;
  state.combo = streak;
  state.maxComboToday = Math.max(state.maxComboToday, streak);
  state.dailyScore += score;
  state.bestScore = Math.max(state.bestScore, state.dailyScore);
  return { ok: true, base, tip, payout, combo: streak, multiplier, score, dailyScore: state.dailyScore };
}

/** A customer gave up / ran off: one heart, one lost customer today, combo reset. */
export function loseCustomer(state: GameState): void {
  state.lostToday += 1;
  state.hearts = Math.max(0, state.hearts - 1);
  resetCombo(state);
}

export function remainingCustomers(state: GameState): number {
  return Math.max(0, state.dayCustomers - state.servedToday - state.lostToday);
}

export function isDayComplete(state: GameState): boolean {
  return remainingCustomers(state) <= 0;
}

export function isGameOver(state: GameState): boolean {
  return state.hearts <= 0;
}

/** Advance to the next day (reset daily counters, keep money/upgrades/hearts). */
export function nextDay(state: GameState): void {
  state.day += 1;
  state.bestDay = Math.max(state.bestDay, state.day);
  state.clock = 0;
  state.servedToday = 0;
  state.lostToday = 0;
  state.dayCustomers = customersPerDay(state);
  state.earnedToday = 0;
  state.combo = 0;
  state.maxComboToday = 0;
  state.dailyScore = 0;
}

export function clockLabel(clockSeconds: number): string {
  // shift opens at 18:00; one game hour = 60 real seconds
  const safe = Number.isFinite(clockSeconds) ? Math.max(0, clockSeconds) : 0;
  const totalMinutes = Math.floor((18 * 60 + safe / 60) % 1440);
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function rupiah(n: number): string {
  const v = Math.round(Number.isFinite(n) ? n : 0);
  return 'Rp' + v.toLocaleString('id-ID');
}

// ------------------------------------------------------------------ persistence

function finiteInt(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

/** Repair/upgrade any saved payload into a valid GameState (old or corrupt saves never crash). */
export function migrateSave(raw: unknown): GameState {
  const base = newGame();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const r = raw as Record<string, unknown>;
  const upRaw = r.upgrades && typeof r.upgrades === 'object' ? (r.upgrades as Record<string, unknown>) : {};
  const upgrades: Upgrades = { shelf: 0, customers: 0, patience: 0, price: 0 };
  for (const def of UPGRADES) upgrades[def.id] = finiteInt(upRaw[def.id], 0, 0, def.max);
  const day = finiteInt(r.day, 1, 1);
  const servedToday = finiteInt(r.servedToday, 0, 0);
  const lostToday = finiteInt(r.lostToday, 0, 0);
  const defaultDayCustomers = BASE_CUSTOMERS + upgrades.customers;
  const dailyScore = finiteInt(r.dailyScore, 0, 0);
  return {
    version: SAVE_VERSION,
    money: finiteInt(r.money, 0, 0),
    hearts: finiteInt(r.hearts, MAX_HEARTS, 0, MAX_HEARTS),
    day,
    clock: typeof r.clock === 'number' && Number.isFinite(r.clock) ? Math.max(0, r.clock) : 0,
    servedToday,
    lostToday,
    // legacy saves had no dayCustomers: preserve a day that was already complete under the old rule
    dayCustomers: finiteInt(
      r.dayCustomers,
      defaultDayCustomers,
      1,
      MAX_CUSTOMERS_PER_DAY,
    ),
    servedTotal: finiteInt(r.servedTotal, 0, 0),
    earnedToday: finiteInt(r.earnedToday, 0, 0),
    bestDay: Math.max(day, finiteInt(r.bestDay, 1, 1)),
    upgrades,
    // older saves (v0/v1) had no tutorial flag: show the onboarding once
    tutorialSeen: r.tutorialSeen === true,
    // v3 juice fields: older saves simply start with no streak / score
    combo: finiteInt(r.combo, 0, 0, 9999),
    maxComboToday: finiteInt(r.maxComboToday, 0, 0, 9999),
    dailyScore,
    bestScore: Math.max(dailyScore, finiteInt(r.bestScore, 0, 0)),
  };
}

export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function serializeSave(state: GameState): string {
  return JSON.stringify({ ...state, version: SAVE_VERSION });
}

export function loadSave(storage: SaveStorage | null | undefined, key = SAVE_KEY): GameState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return migrateSave(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeSave(storage: SaveStorage | null | undefined, state: GameState, key = SAVE_KEY): void {
  if (!storage) return;
  try {
    storage.setItem(key, serializeSave(state));
  } catch {
    // quota / private mode: keep playing without persisting
  }
}

/** True when the saved state has a partially played run worth showing as "Lanjutkan". */
export function hasProgress(state: GameState): boolean {
  return state.day > 1 || state.servedTotal > 0 || state.money > 0 || state.earnedToday > 0 || state.servedToday > 0 || state.lostToday > 0;
}
