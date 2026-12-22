import { describe, expect, it } from 'vitest';
import {
  CHARACTER_CLIPS,
  FLEE_SPEED,
  PHASE_CLIP,
  WALK_IN_SPEED,
  WALK_OUT_SPEED,
  findClip,
  isOneShotPhase,
  nextCharacterPhase,
  oneShotFallbackSeconds,
  parseCustomerManifest,
  pickCharacter,
  resolveClipPlan,
  walkTimeScale,
  type CharacterPhase,
} from '../src/core/characters';

describe('parseCustomerManifest', () => {
  it('accepts the real customers.json shape', () => {
    const m = parseCustomerManifest({
      characters: [
        { file: 'customer_m.glb', animations: ['idle', 'walk', 'order', 'pay'], height_m: 1.77, forward: '+Z' },
        { file: 'customer_f.glb', animations: ['idle', 'walk', 'order', 'pay'], height_m: 1.66, forward: '+Z' },
      ],
    });
    expect(m?.characters).toHaveLength(2);
    expect(m?.characters[0]).toMatchObject({ file: 'customer_m.glb', height_m: 1.77, forward: '+Z' });
    expect(m?.characters[1].height_m).toBe(1.66);
  });

  it('drops invalid entries, defaults forward and rejects corrupt payloads', () => {
    const m = parseCustomerManifest({
      characters: [
        { file: 'ok.glb', animations: ['idle'], height_m: 1.5 },
        { file: 'nope.txt', animations: ['idle'], height_m: 1.5 },
        { file: '../evil.glb', animations: ['idle'], height_m: 1.5 },
        { file: 'noanim.glb', animations: [], height_m: 1.5 },
        { file: 'short.glb', animations: ['idle'], height_m: 0.1 },
        { file: 'tall.glb', animations: ['idle'], height_m: '1.8' },
        { file: 'nan.glb', animations: ['idle'], height_m: NaN },
        null,
        'x',
      ],
    });
    expect(m?.characters).toHaveLength(1);
    expect(m?.characters[0].forward).toBe('+Z');
    for (const bad of [null, undefined, 42, 'x', [], {}, { characters: [] }, { characters: 'x' }]) {
      expect(parseCustomerManifest(bad)).toBeNull();
    }
  });
});

describe('pickCharacter', () => {
  it('is deterministic and alternates between characters by customer id', () => {
    expect([1, 2, 3, 4, 5].map((id) => pickCharacter(id, 2))).toEqual([0, 1, 0, 1, 0]);
    expect(pickCharacter(2, 2)).toBe(pickCharacter(2, 2));
    expect([1, 2, 3].map((id) => pickCharacter(id, 3))).toEqual([0, 1, 2]);
  });

  it('clamps weird ids/counts', () => {
    expect(pickCharacter(0, 2)).toBe(0);
    expect(pickCharacter(-4, 2)).toBe(0);
    expect(pickCharacter(NaN, 2)).toBe(0);
    expect(pickCharacter(3, 0)).toBe(0);
    expect(pickCharacter(3, -1)).toBe(0);
    expect(pickCharacter(2.9, 2)).toBe(1);
  });
});

describe('clip lookup', () => {
  it('finds clips exactly then case-insensitively, null otherwise', () => {
    const clips = [{ name: 'Idle' }, { name: 'walk' }, { name: 'Order' }, { name: 'Pay' }];
    expect(findClip(clips, 'walk')?.name).toBe('walk');
    expect(findClip(clips, 'idle')?.name).toBe('Idle');
    expect(findClip(clips, 'PAY')?.name).toBe('Pay');
    expect(findClip(clips, 'jump')).toBeNull();
    expect(findClip(clips, '')).toBeNull();
    expect(findClip([], 'idle')).toBeNull();
  });

  it('maps every visible phase to a contractual clip and flags one-shots', () => {
    const phases: Exclude<CharacterPhase, 'done'>[] = ['walk_in', 'order', 'idle', 'pay', 'walk_out'];
    for (const p of phases) expect(CHARACTER_CLIPS).toContain(PHASE_CLIP[p]);
    expect(PHASE_CLIP.walk_in).toBe('walk');
    expect(PHASE_CLIP.walk_out).toBe('walk');
    expect(PHASE_CLIP.pay).toBe('pay');
    expect(isOneShotPhase('order')).toBe(true);
    expect(isOneShotPhase('pay')).toBe(true);
    expect(isOneShotPhase('idle')).toBe(false);
    expect(isOneShotPhase('walk_in')).toBe(false);
    expect(oneShotFallbackSeconds('order')).toBeGreaterThan(0);
    expect(oneShotFallbackSeconds('pay')).toBe(1.8);
  });
});

describe('resolveClipPlan (mock GLB animation lists)', () => {
  it('maps the four contractual clips and reports missing ones as null', () => {
    const full = resolveClipPlan([{ name: 'idle' }, { name: 'walk' }, { name: 'order' }, { name: 'pay' }]);
    expect(Object.values(full).every(Boolean)).toBe(true);
    expect(full.walk?.name).toBe('walk');
    const partial = resolveClipPlan([{ name: 'Walk' }, { name: 'idle' }]);
    expect(partial.walk?.name).toBe('Walk');
    expect(partial.idle?.name).toBe('idle');
    expect(partial.order).toBeNull();
    expect(partial.pay).toBeNull();
    const empty = resolveClipPlan([]);
    expect(empty).toEqual({ idle: null, walk: null, order: null, pay: null });
  });
});

describe('customer animation state machine', () => {
  it('walk in → order (one-shot) → idle → pay → walk out → done', () => {
    let p: CharacterPhase = 'walk_in';
    p = nextCharacterPhase(p, 'arrived'); expect(p).toBe('order');
    p = nextCharacterPhase(p, 'orderDone'); expect(p).toBe('idle');
    p = nextCharacterPhase(p, 'served'); expect(p).toBe('pay');
    p = nextCharacterPhase(p, 'payDone'); expect(p).toBe('walk_out');
    p = nextCharacterPhase(p, 'exited'); expect(p).toBe('done');
    expect(nextCharacterPhase(p, 'served')).toBe('done');
    expect(nextCharacterPhase(p, 'exited')).toBe('done');
  });

  it('serving during the order one-shot jumps straight to pay', () => {
    expect(nextCharacterPhase('order', 'served')).toBe('pay');
    expect(nextCharacterPhase('pay', 'payDone')).toBe('walk_out');
  });

  it('patience timeout (fled) always walks out without pay and then despawns', () => {
    for (const start of ['order', 'idle', 'pay', 'walk_in'] as CharacterPhase[]) {
      const out = nextCharacterPhase(start, 'fled');
      expect(out).toBe('walk_out');
      expect(nextCharacterPhase(out, 'payDone')).toBe('walk_out');
      expect(nextCharacterPhase(out, 'exited')).toBe('done');
    }
  });

  it('ignores events that do not apply to the current phase', () => {
    expect(nextCharacterPhase('walk_in', 'served')).toBe('walk_in');
    expect(nextCharacterPhase('walk_in', 'orderDone')).toBe('walk_in');
    expect(nextCharacterPhase('walk_in', 'exited')).toBe('walk_in');
    expect(nextCharacterPhase('order', 'arrived')).toBe('order');
    expect(nextCharacterPhase('order', 'exited')).toBe('order');
    expect(nextCharacterPhase('idle', 'arrived')).toBe('idle');
    expect(nextCharacterPhase('idle', 'orderDone')).toBe('idle');
    expect(nextCharacterPhase('idle', 'payDone')).toBe('idle');
    expect(nextCharacterPhase('pay', 'served')).toBe('pay');
    expect(nextCharacterPhase('pay', 'arrived')).toBe('pay');
    expect(nextCharacterPhase('walk_out', 'served')).toBe('walk_out');
    expect(nextCharacterPhase('walk_out', 'fled')).toBe('walk_out');
    expect(nextCharacterPhase('done', 'fled')).toBe('done');
  });
});

describe('walkTimeScale', () => {
  it('matches the walk cycle to ground speed and clamps extremes', () => {
    expect(walkTimeScale(1.45)).toBe(1);
    expect(walkTimeScale(1.7)).toBeGreaterThan(1);
    expect(walkTimeScale(2.6)).toBeLessThanOrEqual(1.85);
    expect(walkTimeScale(0.2)).toBe(0.6);
    expect(walkTimeScale(NaN)).toBe(1);
    expect(walkTimeScale(-3)).toBe(1);
    expect(walkTimeScale(WALK_IN_SPEED)).toBeCloseTo(1.07, 2);
    expect(walkTimeScale(WALK_OUT_SPEED)).toBeGreaterThan(walkTimeScale(WALK_IN_SPEED));
    expect(walkTimeScale(FLEE_SPEED)).toBeGreaterThan(walkTimeScale(WALK_OUT_SPEED));
  });
});
