/**
 * Grades.
 *
 * A grade is three things, kept apart on purpose: a discipline, a base, and
 * an optional modifier. Splitting them is what lets the pyramid group V5, V5+
 * and V5− into one bar without parsing strings, and it mirrors the database,
 * where grade_base and grade_mod are separate columns.
 *
 * Modifiers differ by discipline — boulders take +/−, rope takes a–d — which
 * is why `modifiersFor` exists rather than one shared list.
 */

export type Discipline = 'boulder' | 'top_rope' | 'lead';

/** Boulder and rope use different scales; this is the axis the UI switches on. */
export type ScaleKind = 'v' | 'yds';

export const V_SCALE = [
  'VB', 'V0', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'V7',
  'V8', 'V9', 'V10', 'V11', 'V12', 'V13', 'V14', 'V15',
] as const;

export const YDS_SCALE = [
  '5.5', '5.6', '5.7', '5.8', '5.9',
  '5.10', '5.11', '5.12', '5.13', '5.14', '5.15',
] as const;

/** What the pyramid opens on before the climber adds grades either side. */
export const DEFAULT_BOULDER_RANGE: [string, string] = ['V1', 'V8'];
export const DEFAULT_ROPE_RANGE: [string, string] = ['5.8', '5.13'];

export const BOULDER_MODIFIERS = ['-', '', '+'] as const;
// Rope grades are written both ways - 5.11a and 5.11+ are both ordinary -
// so both are offered rather than forcing one house convention.
export const ROPE_MODIFIERS = ['-', '', '+', 'a', 'b', 'c', 'd'] as const;

export function scaleKindFor(discipline: Discipline): ScaleKind {
  return discipline === 'boulder' ? 'v' : 'yds';
}

export function scaleFor(discipline: Discipline): readonly string[] {
  return scaleKindFor(discipline) === 'v' ? V_SCALE : YDS_SCALE;
}

/**
 * Modifier options, including the empty one. The blank entry is the plain
 * grade and renders as an unlabelled button, so it needs a spoken name.
 */
export function modifiersFor(discipline: Discipline): readonly string[] {
  return scaleKindFor(discipline) === 'v' ? BOULDER_MODIFIERS : ROPE_MODIFIERS;
}

export function modifierLabel(mod: string): string {
  if (!mod) return 'No modifier';
  if (mod === '+') return 'Plus';
  if (mod === '-') return 'Minus';
  return `Letter ${mod}`;
}

/** 'V5' + '+' → 'V5+'. A null or empty modifier yields the plain grade. */
export function formatGrade(base: string, mod?: string | null): string {
  return mod ? `${base}${mod}` : base;
}

/** Split 'V5+' back into its parts. Unknown input returns a null base. */
export function parseGrade(
  grade: string
): { base: string; mod: string; kind: ScaleKind } | null {
  const v = grade.match(/^(VB|V\d{1,2})([-+]?)$/);
  if (v) return { base: v[1], mod: v[2] ?? '', kind: 'v' };

  const yds = grade.match(/^(5\.\d{1,2})([-+abcd]?)$/);
  if (yds) return { base: yds[1], mod: yds[2] ?? '', kind: 'yds' };

  return null;
}

/**
 * A sortable number for a grade, comparable only within one scale.
 *
 * Modifiers move a grade a third of a step, so V5+ sits above V5 and below
 * V6, and 5.11d above 5.11a. Nothing here converts between V and YDS — that
 * comparison is a judgement call, not a fact, and the UI never needs it now
 * that boulder and rope are separate sections.
 */
export function gradeOrder(base: string, mod?: string | null): number {
  const parsed = parseGrade(formatGrade(base, mod));
  if (!parsed) return Number.NEGATIVE_INFINITY;

  const scale: readonly string[] = parsed.kind === 'v' ? V_SCALE : YDS_SCALE;
  const index = scale.indexOf(parsed.base);
  if (index === -1) return Number.NEGATIVE_INFINITY;

  const offsets: Record<string, number> = {
    '': 0, '-': -0.33, '+': 0.33,
    a: -0.3, b: -0.1, c: 0.1, d: 0.3,
  };
  return index + (offsets[parsed.mod ?? ''] ?? 0);
}

/** The hardest of a set, or null when the set is empty. */
export function hardestGrade(
  grades: { base: string; mod?: string | null }[]
): { base: string; mod?: string | null } | null {
  if (grades.length === 0) return null;
  return grades.reduce((best, g) =>
    gradeOrder(g.base, g.mod) > gradeOrder(best.base, best.mod) ? g : best
  );
}

/**
 * The slice of a scale a pyramid shows, inclusive of both ends.
 * Out-of-range or inverted bounds fall back to the whole scale rather than
 * returning nothing, so a bad stored preference can't blank the screen.
 */
export function visibleScale(
  discipline: Discipline,
  range: [string, string]
): string[] {
  const scale = scaleFor(discipline);
  const lo = scale.indexOf(range[0]);
  const hi = scale.indexOf(range[1]);
  if (lo === -1 || hi === -1 || lo > hi) return [...scale];
  return scale.slice(lo, hi + 1);
}

/** Grades not currently shown — what the "Add a grade" picker offers. */
export function hiddenScale(
  discipline: Discipline,
  range: [string, string]
): string[] {
  const shown = new Set(visibleScale(discipline, range));
  return scaleFor(discipline).filter(g => !shown.has(g));
}

/**
 * Widen a range to include `grade`, in whichever direction it lies.
 * Adding V11 to V1–V8 reveals V9 and V10 too: the pyramid stays contiguous,
 * which is what makes it readable as a pyramid.
 */
export function rangeIncluding(
  discipline: Discipline,
  range: [string, string],
  grade: string
): [string, string] {
  const scale = scaleFor(discipline);
  const target = scale.indexOf(grade);
  if (target === -1) return range;

  const lo = scale.indexOf(range[0]);
  const hi = scale.indexOf(range[1]);
  if (lo === -1 || hi === -1) return [grade, grade];

  return [scale[Math.min(lo, target)], scale[Math.max(hi, target)]];
}
