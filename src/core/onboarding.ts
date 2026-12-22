/**
 * Warung Madura 3D — first-run onboarding content + progress helpers (pure).
 * The tutorial is a 3-step overlay shown once; whether it was seen is stored
 * in the save (`GameState.tutorialSeen`, migrated from older saves).
 */

export interface TutorialStep {
  id: string;
  kicker: string;
  title: string;
  body: string;
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'shelf',
    kicker: 'LANGKAH 1 / 3',
    title: 'Tap barang di rak',
    body: 'Tap barang yang dipesan di rak untuk memasukkannya ke keranjang (maks 3 barang). Tap chip di keranjang untuk membuangnya.',
  },
  {
    id: 'serve',
    kicker: 'LANGKAH 2 / 3',
    title: 'Tap pelanggan untuk menyerahkan',
    body: 'Tap pelanggan yang pesanannya cocok, atau tekan tombol SERAHKAN — tombolnya menunjukkan pelanggan yang akan dilayani.',
  },
  {
    id: 'hearts',
    kicker: 'LANGKAH 3 / 3',
    title: 'Jaga sabar & hati',
    body: 'Bar sabar pelanggan menipis seiring waktu. Salah atau kelebihan barang = sabar turun. Pelanggan kabur = −1 hati; 3 hati habis = game over.',
  },
];

export interface TutorialProgress {
  /** 0-based clamped step index */
  index: number;
  total: number;
  step: TutorialStep;
  isLast: boolean;
  primaryLabel: string;
  dots: string;
}

export function tutorialProgress(step: number, steps: TutorialStep[] = TUTORIAL_STEPS): TutorialProgress {
  const total = steps.length;
  const index = Math.max(0, Math.min(total - 1, Math.floor(Number.isFinite(step) ? step : 0)));
  return {
    index,
    total,
    step: steps[index],
    isLast: index >= total - 1,
    primaryLabel: index >= total - 1 ? 'MULAI JUALAN →' : 'LANJUT →',
    dots: steps.map((_, i) => (i === index ? '●' : '○')).join(' '),
  };
}

/** Tutorial is shown only when the save says it has never been completed/skipped. */
export function shouldShowTutorial(state: { tutorialSeen: boolean }): boolean {
  return !state.tutorialSeen;
}

/** After the last step: clamp to the last index and report completion. */
export function advanceTutorial(step: number, totalSteps: number = TUTORIAL_STEPS.length): { step: number; done: boolean } {
  const next = step + 1;
  if (next >= totalSteps) return { step: Math.max(0, totalSteps - 1), done: true };
  return { step: Math.max(0, next), done: false };
}
