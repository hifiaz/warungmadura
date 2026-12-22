/**
 * Warung Madura 3D — pure RUSH HOUR state (no THREE / DOM imports).
 * Once afterSpawned customers have been scheduled (with at least one more to
 * come) the warung enters a timed rush: faster spawns, more active customers,
 * quicker HUD clock and more 'buru' types. The day still ends after exactly
 * dayCustomers customers, so the economy is untouched. The timer only advances
 * while the game loop is live (paused/background freezes it via dt = 0).
 */

export interface RushConfig {
  /** customers spawned today before the rush can start */
  afterSpawned: number;
  /** seconds the rush lasts (game time) */
  duration: number;
  spawnIntervalNormal: number;
  spawnIntervalRush: number;
  maxActiveNormal: number;
  maxActiveRush: number;
  clockRateNormal: number;
  clockRateRush: number;
}

export const RUSH: RushConfig = {
  afterSpawned: 2,
  duration: 12,
  spawnIntervalNormal: 1.5,
  spawnIntervalRush: 0.8,
  maxActiveNormal: 2,
  maxActiveRush: 3,
  clockRateNormal: 1,
  clockRateRush: 1.6,
};

export interface RushState {
  active: boolean;
  /** seconds left (0 when inactive) */
  remaining: number;
  /** true once the rush has started today (one rush per day) */
  started: boolean;
}

export function createRushState(): RushState {
  return { active: false, remaining: 0, started: false };
}

export function resetRush(st: RushState): void {
  st.active = false;
  st.remaining = 0;
  st.started = false;
}

/** Start the rush if not yet started today (returns true when it just began). */
export function startRush(st: RushState, config: RushConfig = RUSH): boolean {
  if (st.active || st.started) return false;
  st.started = true;
  st.active = true;
  st.remaining = config.duration;
  return true;
}

/** True when the next frame should start today's rush. */
export function shouldStartRush(st: RushState, spawnedToday: number, remainingSpawns: number, config: RushConfig = RUSH): boolean {
  return !st.started && !st.active && spawnedToday >= config.afterSpawned && remainingSpawns > 0;
}

export type RushTick = 'none' | 'active' | 'ended';

/**
 * Advance the rush timer. dt <= 0 / non-finite is ignored (pause/background
 * freeze keeps the remaining time intact); returns 'ended' on the tick it ends.
 */
export function tickRush(st: RushState, dt: number, config: RushConfig = RUSH): RushTick {
  if (!st.active) return 'none';
  if (!Number.isFinite(dt) || dt <= 0) return 'active';
  st.remaining = Math.max(0, st.remaining - Math.min(dt, config.duration));
  if (st.remaining <= 0) {
    st.active = false;
    return 'ended';
  }
  return 'active';
}

export function rushSpawnInterval(st: RushState, config: RushConfig = RUSH): number {
  return st.active ? config.spawnIntervalRush : config.spawnIntervalNormal;
}

export function maxActiveCustomers(st: RushState, config: RushConfig = RUSH): number {
  return st.active ? config.maxActiveRush : config.maxActiveNormal;
}

export function clockRate(st: RushState, config: RushConfig = RUSH): number {
  return st.active ? config.clockRateRush : config.clockRateNormal;
}
