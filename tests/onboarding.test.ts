import { describe, expect, it } from 'vitest';
import {
  TUTORIAL_STEPS,
  advanceTutorial,
  shouldShowTutorial,
  tutorialProgress,
} from '../src/core/onboarding';
import { SAVE_VERSION, loadSave, markTutorialSeen, migrateSave, newGame, serializeSave, type SaveStorage } from '../src/core/game';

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

describe('onboarding content + progress', () => {
  it('has three steps with kicker/title/body', () => {
    expect(TUTORIAL_STEPS).toHaveLength(3);
    for (const s of TUTORIAL_STEPS) {
      expect(s.id).toBeTruthy();
      expect(s.title.length).toBeGreaterThan(3);
      expect(s.body.length).toBeGreaterThan(10);
    }
    expect(TUTORIAL_STEPS[0].kicker).toBe('LANGKAH 1 / 3');
    expect(TUTORIAL_STEPS[2].kicker).toBe('LANGKAH 3 / 3');
  });

  it('tutorialProgress clamps, exposes the last-step label and dots', () => {
    const first = tutorialProgress(0);
    expect(first.index).toBe(0);
    expect(first.total).toBe(3);
    expect(first.isLast).toBe(false);
    expect(first.primaryLabel).toBe('LANJUT →');
    expect(first.dots).toBe('● ○ ○');
    const last = tutorialProgress(2);
    expect(last.isLast).toBe(true);
    expect(last.primaryLabel).toBe('MULAI JUALAN →');
    expect(tutorialProgress(99).index).toBe(2);
    expect(tutorialProgress(-5).index).toBe(0);
    expect(tutorialProgress(NaN).index).toBe(0);
  });

  it('advanceTutorial reports completion at the last step', () => {
    expect(advanceTutorial(0)).toEqual({ step: 1, done: false });
    expect(advanceTutorial(1)).toEqual({ step: 2, done: false });
    expect(advanceTutorial(2)).toEqual({ step: 2, done: true });
  });

  it('shouldShowTutorial only when the save has not seen it', () => {
    expect(shouldShowTutorial({ tutorialSeen: false })).toBe(true);
    expect(shouldShowTutorial({ tutorialSeen: true })).toBe(false);
  });
});

describe('tutorial flag in the save (v2+ + migration)', () => {
  it('new games start with tutorialSeen=false; markTutorialSeen persists', () => {
    const st = newGame();
    expect(st.tutorialSeen).toBe(false);
    expect(SAVE_VERSION).toBe(3);
    const store = memStorage();
    markTutorialSeen(st);
    store.setItem('k', serializeSave(st));
    expect(JSON.parse(store.data.k).version).toBe(SAVE_VERSION);
    const loaded = loadSave(store, 'k')!;
    expect(loaded.tutorialSeen).toBe(true);
    expect(loaded).toEqual(st);
  });

  it('migrates legacy saves (no flag) to tutorialSeen=false and accepts only booleans', () => {
    expect(migrateSave({ version: 1, money: 9000, day: 2 }).tutorialSeen).toBe(false);
    expect(migrateSave({ tutorialSeen: true, day: 3 }).tutorialSeen).toBe(true);
    for (const bad of ['true', 1, {}, null, []]) {
      expect(migrateSave({ tutorialSeen: bad }).tutorialSeen).toBe(false);
    }
    // corrupt payloads still resolve to a valid v2 state
    for (const bad of [null, 42, 'x', []]) {
      const s = migrateSave(bad);
      expect(s.version).toBe(SAVE_VERSION);
      expect(s.tutorialSeen).toBe(false);
    }
  });

  it('newGame can preserve the seen flag when starting a new run', () => {
    expect(newGame(5, true)).toMatchObject({ bestDay: 5, tutorialSeen: true, day: 1 });
    expect(newGame(5).tutorialSeen).toBe(false);
  });
});
