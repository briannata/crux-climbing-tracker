import { buildTheme, gradeRamp, contrast, parseCoolorsUrl, DEFAULT_PALETTE } from './theme.ts';
import {
  gradeOrder, hardestGrade, visibleScale, hiddenScale, rangeIncluding,
  modifiersFor, formatGrade, parseGrade,
} from './grades.ts';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);
};

// The theme promises specific contrast floors. Verify them, both schemes,
// across palettes with very different lightness spreads.
const palettes: [string, string[]][] = [
  ['Meadow', DEFAULT_PALETTE],
  ['Sage', ['cad2c5', '84a98c', '52796f', '354f52', '2f3e46']],
  ['Dusk', ['22223b', '4a4e69', '9a8c98', 'c9ada7', 'f2e9e4']],
  ['Sandstone', ['264653', '2a9d8f', 'e9c46a', 'f4a261', 'e76f51']],
  ['two-stop', ['000000', 'ffffff']],
];
for (const [name, palette] of palettes) {
  for (const scheme of ['light', 'dark'] as const) {
    const t = buildTheme(palette, scheme);
    const text = contrast(t.text, t.bg);
    const muted = contrast(t.muted, t.bg);
    const accent = contrast(t.accent, t.bg);
    const onAccent = contrast(t.onAccent, t.accent);
    check(`${name}/${scheme} text >= 7`, text >= 7, text.toFixed(2));
    check(`${name}/${scheme} muted >= 4.5`, muted >= 4.5, muted.toFixed(2));
    check(`${name}/${scheme} accent >= 4.5`, accent >= 4.5, accent.toFixed(2));
    check(`${name}/${scheme} onAccent >= 4.5`, onAccent >= 4.5, onAccent.toFixed(2));
  }
}

// The ramp must be monotonic in lightness, or "harder" stops reading as harder.
for (const scheme of ['light', 'dark'] as const) {
  const ramp = gradeRamp(DEFAULT_PALETTE, scheme, 10);
  const lums = ramp.map(c => contrast(c, '#ffffff'));
  const monotonic = lums.every((v, i) => i === 0 || (scheme === 'light' ? v >= lums[i - 1] : v <= lums[i - 1]));
  check(`ramp/${scheme} monotonic`, monotonic);
  check(`ramp/${scheme} length`, ramp.length === 10);
}

check('coolors palette url', JSON.stringify(parseCoolorsUrl('https://coolors.co/palette/faf3dd-c8d5b9-8fc0a9-68b0ab-4a7c59')) === JSON.stringify(['faf3dd','c8d5b9','8fc0a9','68b0ab','4a7c59']));
check('coolors bare url', parseCoolorsUrl('coolors.co/264653-2a9d8f-e9c46a')?.length === 3);
check('coolors rejects junk', parseCoolorsUrl('https://example.com/nope') === null);
check('coolors rejects bad hex', parseCoolorsUrl('coolors.co/zzzzzz-ffffff') === null);

check('V5+ above V5', gradeOrder('V5', '+') > gradeOrder('V5'));
check('V5+ below V6', gradeOrder('V5', '+') < gradeOrder('V6'));
check('5.11d above 5.11a', gradeOrder('5.11', 'd') > gradeOrder('5.11', 'a'));
check('VB below V0', gradeOrder('VB') < gradeOrder('V0'));
check('hardest picks V7', hardestGrade([{ base: 'V3' }, { base: 'V7' }, { base: 'V5', mod: '+' }])?.base === 'V7');
check('hardest of empty is null', hardestGrade([]) === null);
check('formatGrade plain', formatGrade('V4', '') === 'V4');
check('parseGrade V4+', parseGrade('V4+')?.mod === '+');
check('parseGrade junk', parseGrade('banana') === null);

check('visible V1-V8 is 8', visibleScale('boulder', ['V1', 'V8']).length === 8);
check('hidden excludes shown', !hiddenScale('boulder', ['V1', 'V8']).includes('V4'));
check('hidden includes VB', hiddenScale('boulder', ['V1', 'V8']).includes('VB'));
check('bad range falls back to full scale', visibleScale('boulder', ['V9', 'V2']).length === 17);
check('adding V11 widens upward', rangeIncluding('boulder', ['V1', 'V8'], 'V11')[1] === 'V11');
check('adding VB widens downward', rangeIncluding('boulder', ['V1', 'V8'], 'VB')[0] === 'VB');
check('rope modifiers include letters', modifiersFor('lead').includes('c'));
check('rope modifiers include signs', modifiersFor('lead').includes('+') && modifiersFor('lead').includes('-'));
// A rope grade written with a sign has to sort against one written with a
// letter, or a pyramid built from a mix of the two conventions is nonsense.
check('5.11- sorts below 5.11', gradeOrder('5.11', '-') < gradeOrder('5.11', ''));
check('5.11+ sorts above 5.11', gradeOrder('5.11', '+') > gradeOrder('5.11', ''));
check('5.11+ sorts below 5.12', gradeOrder('5.11', '+') < gradeOrder('5.12', ''));
check('5.11a sorts below 5.11d', gradeOrder('5.11', 'a') < gradeOrder('5.11', 'd'));
check('boulder modifiers are signs', modifiersFor('boulder').includes('+'));

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
