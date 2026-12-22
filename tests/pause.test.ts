import { describe, expect, it } from 'vitest';
import {
  closePause,
  createPauseState,
  openPause,
  pauseActionLabel,
  resetPauseConfirm,
  shouldAutoPause,
  tapPauseAction,
} from '../src/core/pause';

describe('pause state machine', () => {
  it('opens and closes, resetting any pending confirmation', () => {
    const st = createPauseState();
    expect(st).toEqual({ paused: false, pendingConfirm: null });
    openPause(st);
    expect(st.paused).toBe(true);
    expect(tapPauseAction(st, 'restart')).toBe('confirm');
    expect(st.pendingConfirm).toBe('restart');
    closePause(st);
    expect(st).toEqual({ paused: false, pendingConfirm: null });
  });

  it('ignores actions while not paused', () => {
    const st = createPauseState();
    expect(tapPauseAction(st, 'resume')).toBe('none');
    expect(tapPauseAction(st, 'quit')).toBe('none');
    expect(st.pendingConfirm).toBeNull();
  });

  it('resume fires immediately and clears pending confirmation', () => {
    const st = createPauseState();
    openPause(st);
    expect(tapPauseAction(st, 'quit')).toBe('confirm');
    expect(tapPauseAction(st, 'resume')).toBe('resume');
    expect(st.pendingConfirm).toBeNull();
  });

  it('restart and quit need two taps on the same action', () => {
    const st = createPauseState();
    openPause(st);
    expect(tapPauseAction(st, 'restart')).toBe('confirm');
    // tapping a different action switches the pending confirmation instead of firing
    expect(tapPauseAction(st, 'quit')).toBe('confirm');
    expect(st.pendingConfirm).toBe('quit');
    expect(tapPauseAction(st, 'quit')).toBe('quit');
    expect(st.pendingConfirm).toBeNull();

    expect(tapPauseAction(st, 'restart')).toBe('confirm');
    expect(tapPauseAction(st, 'restart')).toBe('restart');
  });

  it('resetPauseConfirm returns buttons to their idle label', () => {
    const st = createPauseState();
    openPause(st);
    expect(pauseActionLabel(st, 'restart')).toBe('RESTART MATCH');
    expect(pauseActionLabel(st, 'quit')).toBe('FORFEIT / KELUAR');
    tapPauseAction(st, 'restart');
    expect(pauseActionLabel(st, 'restart')).toMatch(/Yakin/);
    expect(pauseActionLabel(st, 'quit')).toBe('FORFEIT / KELUAR');
    resetPauseConfirm(st);
    expect(st.pendingConfirm).toBeNull();
    expect(pauseActionLabel(st, 'restart')).toBe('RESTART MATCH');
  });
});

describe('shouldAutoPause', () => {
  it('auto-pauses only a running match that is hidden with no overlay open', () => {
    expect(shouldAutoPause(true, false, false, true)).toBe(true);
    expect(shouldAutoPause(true, false, false, false)).toBe(false);
    expect(shouldAutoPause(false, false, false, true)).toBe(false);
    expect(shouldAutoPause(true, true, false, true)).toBe(false);
    expect(shouldAutoPause(true, false, true, true)).toBe(false);
  });
});
