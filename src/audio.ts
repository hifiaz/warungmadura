/**
 * Minimal audio gate for pause: suspends every registered AudioContext and any
 * playing <audio>/<video> element, and on resume only un-suspends contexts and
 * resumes the media elements that the gate itself paused (autoplay-safe).
 */

const contexts = new Set<AudioContext>();
const pausedMedia = new Set<HTMLMediaElement>();

/** Register an AudioContext so the pause gate suspends/resumes it. */
export function registerAudioContext(ctx: AudioContext): AudioContext {
  contexts.add(ctx);
  return ctx;
}

export function unregisterAudioContext(ctx: AudioContext): void {
  contexts.delete(ctx);
}

/** Lazily create (once) the game's AudioContext; call from a user gesture. */
export function ensureAudioContext(): AudioContext | null {
  if (contexts.size) return [...contexts][0];
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return registerAudioContext(new Ctor());
  } catch {
    return null;
  }
}

/** Existing game AudioContext (never creates one); null before the first gesture. */
export function currentAudioContext(): AudioContext | null {
  for (const ctx of contexts) return ctx;
  return null;
}

export function audioGateState(): { contexts: number; states: string[]; pausedMedia: number } {
  return {
    contexts: contexts.size,
    states: [...contexts].map((c) => c.state),
    pausedMedia: pausedMedia.size,
  };
}

export function setAudioSuspended(suspended: boolean): void {
  if (suspended) {
    for (const el of Array.from(document.querySelectorAll<HTMLMediaElement>('audio, video'))) {
      try {
        if (!el.paused && !el.ended) {
          pausedMedia.add(el);
          el.pause();
        }
      } catch {
        // ignore media errors
      }
    }
    for (const ctx of contexts) {
      try {
        if (ctx.state === 'running') void ctx.suspend();
      } catch {
        // ignore audio context errors
      }
    }
    return;
  }
  for (const ctx of contexts) {
    try {
      if (ctx.state === 'suspended') void ctx.resume();
    } catch {
      // ignore audio context errors
    }
  }
  for (const el of [...pausedMedia]) {
    pausedMedia.delete(el);
    try {
      if (!el.isConnected) continue;
      const p = el.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // ignore media errors
    }
  }
}
