/**
 * Height, wingspan and ape index.
 *
 * Stored in centimetres because that is what the database holds and what
 * converts cleanly; shown in feet and inches because that is how the
 * climber who asked for this screen talks about her own height.
 *
 * Ape index is derived, never stored: span minus height. Keeping only the
 * two measurements means the index can never drift out of step with them.
 */
const CM_PER_INCH = 2.54;

export function cmFromFeetInches(feet: number, inches: number): number {
  return Math.round((feet * 12 + inches) * CM_PER_INCH * 10) / 10;
}

export function feetInchesFromCm(cm: number): { feet: number; inches: number } {
  const total = Math.round(cm / CM_PER_INCH);
  return { feet: Math.floor(total / 12), inches: total % 12 };
}

/** 162.6 → `5'4"`. */
export function formatHeight(cm: number): string {
  const { feet, inches } = feetInchesFromCm(cm);
  return `${feet}'${inches}"`;
}

/**
 * Span minus height, in whole inches. Null unless both are known — an ape
 * index guessed from one measurement is not an ape index.
 */
export function apeInches(heightCm: number | null, wingspanCm: number | null): number | null {
  if (heightCm == null || wingspanCm == null) return null;
  return Math.round((wingspanCm - heightCm) / CM_PER_INCH);
}

/** `+2" APE`, `−1" APE`, or `EVEN APE` at zero. */
export function formatApe(inches: number): string {
  if (inches === 0) return 'EVEN APE';
  // A real minus sign: a hyphen next to a quote mark reads as a typo.
  return `${inches > 0 ? '+' : '−'}${Math.abs(inches)}" APE`;
}
