import { describe, expect, it } from 'vitest';
import {
  COMBO_LADDER,
  MAX_COMBO_MULT,
  SAVE_VERSION,
  TIP_BASE,
  TIP_LARGE_ORDER,
  comboMultiplier,
  loseCustomer,
  migrateSave,
  newGame,
  nextDay,
  resetCombo,
  round500,
  scoreFor,
  serveCart,
  tipFor,
} from '../src/core/game';
import {
  SFX_NAMES,
  getSfxVolume,
  loadSfxPreference,
  playSfx,
  setSfxVolume,
  sfxSequence,
  toggleSfx,
} from '../src/core/sfx';

describe('combo ladder', () => {
  it('rises x1 -> x1.25 -> x1.5 -> x2 and caps at x3', () => {
    expect(comboMultiplier(0)).toBe(1);
    expect(comboMultiplier(1)).toBe(1);
    expect(comboMultiplier(2)).toBe(1.25);
    expect(comboMultiplier(3)).toBe(1.5);
    expect(comboMultiplier(4)).toBe(2);
    expect(comboMultiplier(10)).toBe(MAX_COMBO_MULT);
    expect(comboMultiplier(NaN)).toBe(1);
    expect(COMBO_LADDER[COMBO_LADDER.length - 1]).toBe(3);
  });

  it('increments on consecutive serves and resets on mismatch / flee', () => {
    const st = newGame();
    const order = ['kopi'];
    const r1 = serveCart(st, order, order, { patienceFrac: 1 });
    const r2 = serveCart(st, order, order, { patienceFrac: 1 });
    const r3 = serveCart(st, order, order, { patienceFrac: 1 });
    expect([r1, r2, r3].map((r) => (r.ok ? [r.combo, r.multiplier] : null))).toEqual([
      [1, 1],
      [2, 1.25],
      [3, 1.5],
    ]);
    expect(st.combo).toBe(3);
    expect(st.maxComboToday).toBe(3);
    resetCombo(st);
    expect(st.combo).toBe(0);
    const r4 = serveCart(st, order, order);
    expect(r4.ok && r4.combo).toBe(1);
    // wrong serve never changes the streak
    st.combo = 4;
    expect(serveCart(st, ['mie'], ['kopi'])).toEqual({ ok: false, reason: 'wrong' });
    expect(st.combo).toBe(4);
    // losing a customer resets the streak
    loseCustomer(st);
    expect(st.combo).toBe(0);
  });

  it('nextDay clears streak, daily score and max combo but keeps bestScore', () => {
    const st = newGame();
    serveCart(st, ['kopi'], ['kopi'], { patienceFrac: 0.8 });
    serveCart(st, ['kopi'], ['kopi'], { patienceFrac: 0.8 });
    expect(st.dailyScore).toBeGreaterThan(0);
    expect(st.bestScore).toBe(st.dailyScore);
    nextDay(st);
    expect(st.combo).toBe(0);
    expect(st.maxComboToday).toBe(0);
    expect(st.dailyScore).toBe(0);
    expect(st.bestScore).toBeGreaterThan(0);
  });
});

describe('speed tip and score', () => {
  it('rounds to 500 and compares fast vs slow favourably', () => {
    expect(round500(749)).toBe(500);
    expect(round500(750)).toBe(1000);
    expect(round500(NaN)).toBe(0);
    const slow = tipFor(0, 1, 1);
    const fast = tipFor(1, 1, 1);
    expect(slow).toBe(TIP_BASE);
    expect(fast).toBe(1000);
    expect(fast).toBeGreaterThan(slow);
    expect(tipFor(0.5, 1, 1)).toBe(round500(500 * 1.3));
  });

  it('multiplies by combo, adds TIP_LARGE_ORDER for 2 items and never changes item prices', () => {
    expect(tipFor(1, 2, 1)).toBe(1500); // 500 * 1.6 * 2 = 1600 -> 1500
    expect(tipFor(0, 1, 2)).toBe(TIP_BASE + TIP_LARGE_ORDER);
    expect(tipFor(1, 1, 2)).toBe(1000 + TIP_LARGE_ORDER);
    // faster serve pays more than slower for the same combo/order
    expect(tipFor(1, 1.25, 1)).toBeGreaterThan(tipFor(0, 1.25, 1));
    const st = newGame();
    const order = ['air', 'mie'];
    const res = serveCart(st, ['mie', 'air'], order, { patienceFrac: 1 });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.base).toBe(8500); // prices untouched (5000 + 3500)
      expect(res.tip).toBe(1000 + TIP_LARGE_ORDER); // 800 -> 1000, then +500 large order
      expect(res.payout).toBe(8500 + 1000 + TIP_LARGE_ORDER);
    }
    expect(st.money).toBe(8500 + 1000 + TIP_LARGE_ORDER);
  });

  it('scores 100 + 50*(combo-1) + round(80 * patience fraction)', () => {
    expect(scoreFor(1, 0)).toBe(100);
    expect(scoreFor(1, 1)).toBe(180);
    expect(scoreFor(2, 0.5)).toBe(150 + 40);
    expect(scoreFor(4, 1)).toBe(100 + 150 + 80);
    expect(scoreFor(1, 5)).toBe(180); // clamped
    expect(scoreFor(1, NaN)).toBe(100);
    const st = newGame();
    const r = serveCart(st, ['kopi'], ['kopi'], { patienceFrac: 0.5 });
    expect(r.ok && r.score).toBe(140);
    expect(st.dailyScore).toBe(140);
    expect(st.bestScore).toBe(140);
  });
});

describe('save v3 migration', () => {
  it('bumps SAVE_VERSION and defaults juice fields for old saves', () => {
    expect(SAVE_VERSION).toBe(3);
    const old = migrateSave({ version: 2, money: 5000, day: 2, tutorialSeen: true });
    expect(old.version).toBe(3);
    expect(old.combo).toBe(0);
    expect(old.maxComboToday).toBe(0);
    expect(old.dailyScore).toBe(0);
    expect(old.bestScore).toBe(0);
    const cur = migrateSave({ dailyScore: 420, bestScore: 900, combo: 2, maxComboToday: 3 });
    expect(cur).toMatchObject({ dailyScore: 420, bestScore: 900, combo: 2, maxComboToday: 3 });
    // corrupt values are repaired
    const bad = migrateSave({ dailyScore: -5, bestScore: 'x', combo: 'oops', maxComboToday: 1e9 });
    expect(bad).toMatchObject({ dailyScore: 0, bestScore: 0, combo: 0, maxComboToday: 9999 });
    // bestScore never drops below today's score
    expect(migrateSave({ dailyScore: 700, bestScore: 100 }).bestScore).toBe(700);
    expect(newGame(3, true, 1200).bestScore).toBe(1200);
    expect(newGame().bestScore).toBe(0);
  });
});

describe('procedural SFX', () => {
  it('provides valid pure note sequences for every cue', () => {
    expect(SFX_NAMES).toEqual(['pick', 'coin', 'wrong', 'serve', 'enter', 'dayDone', 'combo', 'rush']);
    for (const name of SFX_NAMES) {
      const notes = sfxSequence(name);
      expect(notes.length).toBeGreaterThan(0);
      for (const n of notes) {
        expect(n.freq).toBeGreaterThan(20);
        expect(n.dur).toBeGreaterThan(0);
        expect(n.start).toBeGreaterThanOrEqual(0);
        expect(n.gain).toBeGreaterThan(0);
      }
    }
    // coin / serve / dayDone are ascending sequences
    for (const name of ['coin', 'serve', 'dayDone', 'rush'] as const) {
      const f = sfxSequence(name).map((n) => n.freq);
      expect(f.every((v, i) => i === 0 || v > f[i - 1])).toBe(true);
    }
    expect(sfxSequence('dayDone')).toHaveLength(3);
    expect(sfxSequence('wrong')[0].freq).toBeLessThan(300);
    // returns a defensive copy
    sfxSequence('pick')[0].freq = 1;
    expect(sfxSequence('pick')[0].freq).toBe(540);
  });

  it('never throws without AudioContext / window and prefers mute', () => {
    setSfxVolume(0.7);
    for (const name of SFX_NAMES) expect(playSfx(name)).toBe(false);
    expect(playSfx('pick', null)).toBe(false);
    setSfxVolume(0);
    expect(playSfx('pick')).toBe(false);
    setSfxVolume(0.7);
    expect(getSfxVolume()).toBeCloseTo(0.7);
    // malformed fake context does not throw
    expect(playSfx('pick', {} as unknown as AudioContext)).toBe(false);
  });

  it('schedules oscillators on an injected running context and stays silent while suspended', () => {
    const started: number[] = [];
    const fake = {
      state: 'running',
      currentTime: 1,
      destination: {},
      createOscillator: () => ({
        type: 'sine',
        frequency: { setValueAtTime: (f: number) => started.push(f) },
        connect: () => {},
        start: () => {},
        stop: () => {},
      }),
      createGain: () => ({
        gain: { setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
        connect: () => {},
      }),
    } as unknown as AudioContext;
    setSfxVolume(0.7);
    expect(playSfx('dayDone', fake)).toBe(true);
    expect(started).toEqual([523, 659, 784]);
    (fake as unknown as { state: string }).state = 'suspended';
    expect(playSfx('pick', fake)).toBe(false);
  });

  it('persists the mute toggle through a storage adapter', () => {
    const data: Record<string, string> = {};
    const store = { getItem: (k: string) => (k in data ? data[k] : null), setItem: (k: string, v: string) => { data[k] = v; } };
    setSfxVolume(0.7);
    expect(toggleSfx(store)).toBe(false);
    expect(getSfxVolume()).toBe(0);
    expect(data['warungmadura3d.sfx']).toBe('0');
    setSfxVolume(0.7);
    loadSfxPreference(store);
    expect(getSfxVolume()).toBe(0);
    expect(toggleSfx(null)).toBe(true);
    expect(getSfxVolume()).toBe(0.7);
  });
});
