import { describe, expect, it } from 'vitest';
import { PORTRAIT_FOV, PORTRAIT_MAX_FOV, PORTRAIT_REF_ASPECT, portraitFov } from '../src/core/camera';

describe('portrait band FOV', () => {
  it('keeps the base FOV for the reference band and wider (tablet/foldable) bands', () => {
    expect(portraitFov(74, PORTRAIT_REF_ASPECT)).toBe(74);
    expect(portraitFov(74, 0.771)).toBe(74);
    expect(portraitFov(74, 1.0)).toBe(74);
    expect(portraitFov(74, 1.25)).toBe(74);
    expect(portraitFov(74, 2.164)).toBe(74);
    expect(portraitFov(74, 0.77)).toBeGreaterThan(74); // just below reference widens slightly
  });

  it('widens on tall/narrow bands to preserve horizontal coverage, capped at 95°', () => {
    const tall = portraitFov(74, 0.591); // very tall desktop/split window (390x1100 band)
    expect(tall).toBeGreaterThan(85);
    expect(tall).toBeLessThan(95);
    expect(tall).toBeCloseTo(89.0, 0.3);
    expect(portraitFov(74, 0.75)).toBeCloseTo(75.5, 1);
    expect(portraitFov(74, 0.4)).toBe(95);
    expect(portraitFov(74, 0.1)).toBe(PORTRAIT_MAX_FOV);
    // horizontal half-angle (in tan space) is preserved until the cap
    const ref = Math.tan((PORTRAIT_FOV * Math.PI) / 360) * PORTRAIT_REF_ASPECT;
    const got = Math.tan((tall * Math.PI) / 360) * 0.591;
    expect(got).toBeCloseTo(ref, 5);
  });

  it('is defensive about invalid inputs', () => {
    expect(portraitFov(74, NaN)).toBe(74);
    expect(portraitFov(74, 0)).toBe(74);
    expect(portraitFov(74, -1)).toBe(74);
    expect(portraitFov(74, Infinity)).toBe(74);
    expect(portraitFov(NaN, 0.5)).toBe(PORTRAIT_FOV);
    expect(portraitFov(-10, 0.5)).toBe(PORTRAIT_FOV);
  });
});
