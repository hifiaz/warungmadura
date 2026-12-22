/**
 * Warung Madura 3D — pure portrait camera math (no THREE / DOM imports).
 * The portrait band camera is framed for the 390x844 band (aspect ≈ 0.771).
 * On taller/narrower bands the vertical FOV widens just enough to keep the
 * same horizontal coverage (capped at 95°), and narrows back to the base FOV
 * on wider bands (tablets / short phones).
 */
export const PORTRAIT_REF_ASPECT = 0.771;
export const PORTRAIT_FOV = 74;
export const PORTRAIT_MAX_FOV = 95;

export function portraitFov(
  baseFov: number = PORTRAIT_FOV,
  aspect: number = PORTRAIT_REF_ASPECT,
  refAspect: number = PORTRAIT_REF_ASPECT,
  maxFov: number = PORTRAIT_MAX_FOV,
): number {
  if (!Number.isFinite(baseFov) || baseFov <= 0) return PORTRAIT_FOV;
  if (!Number.isFinite(aspect) || aspect <= 0) return baseFov;
  if (aspect >= refAspect) return baseFov;
  const factor = refAspect / aspect;
  const rad = 2 * Math.atan(Math.tan((baseFov * Math.PI) / 360) * factor);
  const deg = (rad * 180) / Math.PI;
  return Math.min(maxFov, deg);
}
