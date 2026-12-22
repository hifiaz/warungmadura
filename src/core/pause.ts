/**
 * Warung Madura 3D — pure pause state machine (no THREE / DOM imports).
 * Pause opens from the HUD button or automatically when the app goes to the
 * background. Restart / quit need a second tap (confirmation) while paused.
 */

export type PauseAction = 'resume' | 'restart' | 'quit';
export type PauseConfirm = 'restart' | 'quit';
export type PauseTapResult = 'none' | 'confirm' | 'resume' | PauseConfirm;

export interface PauseState {
  paused: boolean;
  /** action waiting for the second (confirmation) tap */
  pendingConfirm: PauseConfirm | null;
}

export function createPauseState(): PauseState {
  return { paused: false, pendingConfirm: null };
}

export function openPause(state: PauseState): void {
  state.paused = true;
  state.pendingConfirm = null;
}

export function closePause(state: PauseState): void {
  state.paused = false;
  state.pendingConfirm = null;
}

/** Auto-pause only when a match is running and no other overlay/menu is open. */
export function shouldAutoPause(running: boolean, overlayOpen: boolean, paused: boolean, hidden: boolean): boolean {
  return hidden && running && !overlayOpen && !paused;
}

/**
 * Handle a pause-menu tap. `restart`/`quit` need two taps: the first returns
 * 'confirm' (UI shows "Yakin? Tap lagi"), the second fires the action.
 */
export function tapPauseAction(state: PauseState, action: PauseAction): PauseTapResult {
  if (!state.paused) return 'none';
  if (action === 'resume') {
    state.pendingConfirm = null;
    return 'resume';
  }
  if (state.pendingConfirm === action) {
    state.pendingConfirm = null;
    return action;
  }
  state.pendingConfirm = action;
  return 'confirm';
}

export function resetPauseConfirm(state: PauseState): void {
  state.pendingConfirm = null;
}

/** Label for the pause-menu button (changes on the confirmation tap). */
export function pauseActionLabel(state: PauseState, action: Exclude<PauseAction, 'resume'>): string {
  if (state.pendingConfirm !== action) return action === 'restart' ? 'RESTART MATCH' : 'KELUAR KE MENU';
  return action === 'restart' ? 'Yakin? Tap lagi untuk RESTART' : 'Yakin? Tap lagi untuk KELUAR KE MENU';
}
