/**
 * Warung Madura 3D — procedural WebAudio SFX (no asset files).
 * Pure note tables (unit-testable) + a tiny oscillator player that never
 * throws when there is no AudioContext (SSR / tests), never creates a context
 * on its own (no autoplay before the first user gesture) and stays silent while
 * the game's AudioContext is suspended (pause gate in src/audio.ts).
 */
import { currentAudioContext } from '../audio';

export type SfxName = 'pick' | 'coin' | 'wrong' | 'serve' | 'enter' | 'dayDone' | 'combo' | 'rush';

export interface SfxNote {
  /** Hz */
  freq: number;
  /** seconds from the start of the cue */
  start: number;
  /** seconds */
  dur: number;
  type: OscillatorType;
  /** peak gain before the master volume */
  gain: number;
}

export const SFX_NAMES: SfxName[] = ['pick', 'coin', 'wrong', 'serve', 'enter', 'dayDone', 'combo', 'rush'];

const NOTES: Record<SfxName, SfxNote[]> = {
  // short pop
  pick: [{ freq: 540, start: 0, dur: 0.07, type: 'triangle', gain: 0.3 }],
  // two ascending notes
  coin: [
    { freq: 988, start: 0, dur: 0.07, type: 'square', gain: 0.16 },
    { freq: 1319, start: 0.07, dur: 0.11, type: 'square', gain: 0.16 },
  ],
  // low buzz
  wrong: [{ freq: 150, start: 0, dur: 0.22, type: 'sawtooth', gain: 0.22 }],
  // chime
  serve: [
    { freq: 659, start: 0, dur: 0.1, type: 'sine', gain: 0.28 },
    { freq: 880, start: 0.08, dur: 0.12, type: 'sine', gain: 0.26 },
    { freq: 1175, start: 0.17, dur: 0.18, type: 'sine', gain: 0.22 },
  ],
  // bell when a customer reaches the counter
  enter: [{ freq: 784, start: 0, dur: 0.22, type: 'sine', gain: 0.2 }],
  // 3-note day-complete jingle
  dayDone: [
    { freq: 523, start: 0, dur: 0.16, type: 'triangle', gain: 0.26 },
    { freq: 659, start: 0.16, dur: 0.16, type: 'triangle', gain: 0.26 },
    { freq: 784, start: 0.32, dur: 0.32, type: 'triangle', gain: 0.28 },
  ],
  // rush hour: quick ascending bell
  rush: [
    { freq: 880, start: 0, dur: 0.07, type: 'triangle', gain: 0.26 },
    { freq: 1175, start: 0.07, dur: 0.07, type: 'triangle', gain: 0.26 },
    { freq: 1568, start: 0.14, dur: 0.16, type: 'triangle', gain: 0.28 },
  ],
  // combo up blip
  combo: [
    { freq: 988, start: 0, dur: 0.06, type: 'triangle', gain: 0.24 },
    { freq: 1319, start: 0.06, dur: 0.09, type: 'triangle', gain: 0.24 },
  ],
};

/** Pure tone sequence for a cue (defensive copy). */
export function sfxSequence(name: SfxName): SfxNote[] {
  return (NOTES[name] ?? []).map((n) => ({ ...n }));
}

let sfxVolume = 0.7;
export const SFX_KEY = 'warungmadura3d.sfx';

export function getSfxVolume(): number {
  return sfxVolume;
}

export function setSfxVolume(v: number): void {
  sfxVolume = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

/** Restore the saved mute preference (call once at boot; storage may be null). */
export function loadSfxPreference(storage: { getItem(k: string): string | null } | null): void {
  try {
    const raw = storage?.getItem(SFX_KEY);
    if (raw === '0') setSfxVolume(0);
    else if (raw !== null && raw !== undefined) setSfxVolume(0.7);
  } catch {
    // storage unavailable: keep default volume
  }
}

export function toggleSfx(storage: { setItem(k: string, v: string): void } | null): boolean {
  const on = sfxVolume <= 0;
  setSfxVolume(on ? 0.7 : 0);
  try {
    storage?.setItem(SFX_KEY, on ? '1' : '0');
  } catch {
    // ignore quota / private mode
  }
  return on;
}

/**
 * Play a cue. Returns true when oscillators were scheduled.
 * `overrideCtx` exists only for tests.
 */
export function playSfx(name: SfxName, overrideCtx?: AudioContext | null): boolean {
  if (sfxVolume <= 0) return false;
  let ctx: AudioContext | null = null;
  try {
    ctx = overrideCtx !== undefined ? overrideCtx : currentAudioContext();
  } catch {
    ctx = null;
  }
  if (!ctx || ctx.state === 'suspended' || typeof ctx.createOscillator !== 'function') return false;
  try {
    const now = ctx.currentTime;
    for (const n of sfxSequence(name)) {
      const t0 = now + n.start;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(n.gain * sfxVolume, t0 + Math.min(0.012, n.dur / 3));
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + n.dur + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}
