/**
 * Warung Madura 3D — pure customer-character helpers (no THREE / DOM imports):
 * manifest validation, deterministic character picking, animation-clip lookup,
 * and the customer animation state machine (walk in → order → idle → pay →
 * walk out → despawn; patience timeout skips `pay`).
 */

export type CharacterClip = 'idle' | 'walk' | 'order' | 'pay';
export const CHARACTER_CLIPS: CharacterClip[] = ['idle', 'walk', 'order', 'pay'];

export interface CharacterManifestEntry {
  file: string;
  animations: string[];
  /** authored character height in metres */
  height_m: number;
  forward: string;
}

export interface CharacterManifest {
  characters: CharacterManifestEntry[];
}

/** Validate/normalize `customers.json`; invalid entries are dropped. */
export function parseCustomerManifest(raw: unknown): CharacterManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const list = (raw as { characters?: unknown }).characters;
  if (!Array.isArray(list)) return null;
  const characters: CharacterManifestEntry[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.file !== 'string' || !/^[\w.-]+\.glb$/i.test(r.file) || r.file.includes('..')) continue;
    const height = typeof r.height_m === 'number' && Number.isFinite(r.height_m) ? r.height_m : NaN;
    if (!(height >= 0.3 && height <= 3)) continue;
    const animations = Array.isArray(r.animations)
      ? r.animations.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
      : [];
    if (!animations.length) continue;
    characters.push({
      file: r.file,
      animations,
      height_m: height,
      forward: typeof r.forward === 'string' && r.forward.trim() ? r.forward : '+Z',
    });
  }
  return characters.length ? { characters } : null;
}

/** Deterministic character index for a customer id (1-based id → alternating characters). */
export function pickCharacter(id: number, count: number): number {
  if (!Number.isFinite(count) || count <= 0) return 0;
  const n = Math.floor(count);
  const safeId = Number.isFinite(id) ? Math.max(1, Math.floor(id)) : 1;
  return (safeId - 1) % n;
}

/** Find a clip by exact name, else case-insensitively; null when missing. */
export function findClip<T extends { name?: string }>(clips: readonly T[], name: string): T | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  return (
    clips.find((c) => (c.name ?? '') === name) ??
    clips.find((c) => (c.name ?? '').trim().toLowerCase() === wanted) ??
    null
  );
}

/** Resolve all four contractual clips from a GLB's animation list (missing → null). */
export function resolveClipPlan<T extends { name?: string }>(clips: readonly T[]): Record<CharacterClip, T | null> {
  return {
    idle: findClip(clips, 'idle'),
    walk: findClip(clips, 'walk'),
    order: findClip(clips, 'order'),
    pay: findClip(clips, 'pay'),
  };
}

export type CharacterPhase = 'walk_in' | 'order' | 'idle' | 'pay' | 'walk_out' | 'done';
export type CharacterEvent = 'arrived' | 'orderDone' | 'served' | 'fled' | 'payDone' | 'exited';

/** Clip to play for each visible phase. */
export const PHASE_CLIP: Record<Exclude<CharacterPhase, 'done'>, CharacterClip> = {
  walk_in: 'walk',
  order: 'order',
  idle: 'idle',
  pay: 'pay',
  walk_out: 'walk',
};

/** Pure customer animation state machine. */
export function nextCharacterPhase(phase: CharacterPhase, event: CharacterEvent): CharacterPhase {
  switch (phase) {
    case 'walk_in':
      if (event === 'arrived') return 'order';
      if (event === 'fled') return 'walk_out';
      return phase;
    case 'order':
      if (event === 'orderDone') return 'idle';
      if (event === 'served') return 'pay';
      if (event === 'fled') return 'walk_out';
      return phase;
    case 'idle':
      if (event === 'served') return 'pay';
      if (event === 'fled') return 'walk_out';
      return phase;
    case 'pay':
      if (event === 'payDone') return 'walk_out';
      if (event === 'fled') return 'walk_out';
      return phase;
    case 'walk_out':
      if (event === 'exited') return 'done';
      return phase;
    case 'done':
    default:
      return 'done';
  }
}

export function isOneShotPhase(phase: CharacterPhase): boolean {
  return phase === 'order' || phase === 'pay';
}

/** Fallback duration (seconds) for order/pay when the character has no such clip. */
export function oneShotFallbackSeconds(phase: 'order' | 'pay'): number {
  return phase === 'order' ? 1.8 : 1.8;
}

export const WALK_IN_SPEED = 1.55;
export const WALK_OUT_SPEED = 1.7;
export const FLEE_SPEED = 2.6;
/** ground speed (m/s) at which the authored 1.0 s walk cycle looks natural */
export const WALK_REF_SPEED = 1.45;

/** Match the walk animation speed to the actual ground speed so feet don't slide. */
export function walkTimeScale(speed: number, ref = WALK_REF_SPEED): number {
  const r = Number.isFinite(ref) && ref > 0 ? ref : WALK_REF_SPEED;
  const s = Number.isFinite(speed) && speed > 0 ? speed : r;
  return Math.round(Math.max(0.6, Math.min(1.85, s / r)) * 100) / 100;
}
