import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  audioGateState,
  ensureAudioContext,
  registerAudioContext,
  setAudioSuspended,
  unregisterAudioContext,
} from '../src/audio';

type FakeCtx = AudioContext & {
  state: 'running' | 'suspended';
  suspend: ReturnType<typeof vi.fn>;
  resume: ReturnType<typeof vi.fn>;
};

function fakeCtx(initial: 'running' | 'suspended' = 'running'): FakeCtx {
  const ctx = {
    state: initial,
    suspend: vi.fn(async () => {
      ctx.state = 'suspended';
    }),
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
  };
  return ctx as unknown as FakeCtx;
}

function fakeMedia(initial: { paused: boolean; ended?: boolean; connected?: boolean }) {
  const el = {
    paused: initial.paused,
    ended: initial.ended ?? false,
    isConnected: initial.connected ?? true,
    pause: vi.fn(() => {
      el.paused = true;
    }),
    play: vi.fn(() => {
      el.paused = false;
      return Promise.resolve();
    }),
  };
  return el;
}

const g = globalThis as unknown as { window?: unknown; document?: unknown };
const originalWindow = g.window;
const originalDocument = g.document;
const registered: AudioContext[] = [];
const media: ReturnType<typeof fakeMedia>[] = [];

beforeEach(() => {
  // node test env: default to a document with no media elements
  g.document = { querySelectorAll: () => [] };
});

afterEach(() => {
  for (const ctx of registered.splice(0)) unregisterAudioContext(ctx);
  media.length = 0;
  g.window = originalWindow;
  g.document = originalDocument;
});

function useMedia(elements: ReturnType<typeof fakeMedia>[]): void {
  media.length = 0;
  media.push(...elements);
  g.document = { querySelectorAll: () => elements };
}

describe('audio gate', () => {
  it('suspends a running AudioContext on pause and resumes it on resume', () => {
    const ctx = fakeCtx('running');
    registered.push(registerAudioContext(ctx));
    expect(audioGateState()).toMatchObject({ contexts: 1, states: ['running'] });
    setAudioSuspended(true);
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('suspended');
    setAudioSuspended(false);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(ctx.state).toBe('running');
    // already-running context is not suspended again when resume is called repeatedly
    setAudioSuspended(false);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
  });

  it('does not call suspend on contexts that are already suspended and resumes them on resume', () => {
    const ctx = fakeCtx('suspended');
    registered.push(registerAudioContext(ctx));
    setAudioSuspended(true);
    expect(ctx.suspend).not.toHaveBeenCalled();
    setAudioSuspended(false);
    expect(ctx.resume).toHaveBeenCalledTimes(1);
  });

  it('ensureAudioContext lazily creates one window.AudioContext and reuses it', () => {
    const created: FakeCtx[] = [];
    class FakeAudioContext {
      state: 'running' | 'suspended' = 'running';
      suspend = vi.fn(async () => {});
      resume = vi.fn(async () => {});
      constructor() {
        created.push(this as unknown as FakeCtx);
      }
    }
    g.window = { AudioContext: FakeAudioContext };
    const a = ensureAudioContext();
    const b = ensureAudioContext();
    expect(a).toBe(b);
    expect(created).toHaveLength(1);
    expect(audioGateState().contexts).toBe(1);
    if (a) registered.push(a);
  });

  it('returns null when no AudioContext constructor exists', () => {
    g.window = {};
    expect(ensureAudioContext()).toBeNull();
  });

  it('pauses playing media on suspend and resumes only what the gate paused', () => {
    const playing = fakeMedia({ paused: false });
    const alreadyPaused = fakeMedia({ paused: true });
    const ended = fakeMedia({ paused: false, ended: true });
    useMedia([playing, alreadyPaused, ended]);

    setAudioSuspended(true);
    expect(playing.pause).toHaveBeenCalledTimes(1);
    expect(playing.paused).toBe(true);
    expect(ended.pause).not.toHaveBeenCalled();
    expect(alreadyPaused.pause).not.toHaveBeenCalled();
    expect(audioGateState().pausedMedia).toBe(1);

    setAudioSuspended(false);
    expect(playing.play).toHaveBeenCalledTimes(1);
    expect(playing.paused).toBe(false);
    expect(alreadyPaused.play).not.toHaveBeenCalled();
    expect(alreadyPaused.paused).toBe(true);
    expect(ended.play).not.toHaveBeenCalled();
    expect(audioGateState().pausedMedia).toBe(0);
  });

  it('does not resume media that was disconnected while paused', () => {
    const el = fakeMedia({ paused: false });
    useMedia([el]);
    setAudioSuspended(true);
    el.isConnected = false;
    setAudioSuspended(false);
    expect(el.play).not.toHaveBeenCalled();
    expect(el.paused).toBe(true);
    expect(audioGateState().pausedMedia).toBe(0);
  });
});
