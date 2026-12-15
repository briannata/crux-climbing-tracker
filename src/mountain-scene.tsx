/**
 * A pixel-art mountain at first light, drawn entirely from the climber's
 * own palette.
 *
 * Nothing here is an image file. The whole scene is generated: sky bands,
 * ridgelines, snow caps, the sea of cloud and the sun are all computed from
 * the palette stops at render time, so changing the palette repaints the
 * mountain rather than leaving a picture that no longer matches the app.
 *
 * Three details worth knowing before changing it:
 *
 *  - The grid is square-pixel by construction. COLS is fixed and ROWS is
 *    derived from the measured frame, so the SVG can stretch edge to edge
 *    with preserveAspectRatio="none" and still never produce an oblong
 *    "pixel". Cropping instead would misalign the drifting cloud layers,
 *    which rely on one viewBox unit being the same width everywhere.
 *
 *  - Every filled region is a single path, not a column of rects. Rects
 *    sharing an edge do not meet cleanly once the viewBox is scaled by a
 *    non-integer factor, and the hairline seams between them showed up as
 *    vertical streaks down the mountainside.
 *
 *  - Terrain comes from a seeded generator, never Math.random. A mountain
 *    that reshuffled its peaks on every re-render would be unsettling in a
 *    way that is hard to name and impossible to unsee.
 *
 * The composition is an original scene in the flat pixel-landscape idiom -
 * low sun, layered ridges, cloud sea - not a trace of any particular work.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Animated, Easing, AccessibilityInfo, StyleSheet,
  type LayoutChangeEvent, type ViewStyle,
} from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { mix, normalizeHex, luminance, type Scheme } from './theme.ts';

const COLS = 76;          // horizontal resolution of the pixel grid
const HORIZON_F = 0.60;   // where sky gives way to land, within the band
const BAND_F = 0.84;      // the composition's own height, as a fraction of COLS
const SEED = 0xc0ffee;

type Anchor = [number, number];   // both values are fractions, 0..1
type Shape = { d: string; fill: string; o?: number };

// ─── small deterministic helpers ───────────────────────────────────────────

/** Seeded PRNG, so the same palette always yields the same mountain. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A continuous colour ramp across the palette, darkest to lightest.
 *
 * Sorting by luminance rather than trusting the given order is what lets any
 * palette work: a coolors link can list its stops in any sequence, and the
 * sky still has to come out lighter at the horizon than overhead.
 */
function makeRamp(palette: string[]): (t: number) => string {
  const stops = palette.map(normalizeHex).sort((a, b) => luminance(a) - luminance(b));
  if (stops.length === 0) return () => '#888888';
  if (stops.length === 1) return () => stops[0];
  return (t: number) => {
    const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
    const i = Math.min(stops.length - 2, Math.floor(x));
    return mix(stops[i], stops[i + 1], x - i);
  };
}

/**
 * The scene is composed at a fixed landscape size and pinned to the bottom
 * of the frame; a taller frame simply gets more sky above it. Scaling the
 * composition to fill instead stretched the ridgeline into spikes on a
 * portrait screen.
 */
function metrics(rows: number) {
  const band = Math.min(rows, Math.round(COLS * BAND_F));
  const base = rows - band;
  return { band, base, row: (f: number) => base + f * band, horizon: Math.round(base + HORIZON_F * band) };
}

/** Linear interpolation through anchors, jittered and snapped to the grid. */
function ridge(anchors: Anchor[], m: ReturnType<typeof metrics>, jitter: number, rand: () => number): number[] {
  const line: number[] = [];
  for (let x = 0; x < COLS; x++) {
    const f = x / (COLS - 1);
    let i = 0;
    while (i < anchors.length - 2 && anchors[i + 1][0] <= f) i++;
    const [x0, y0] = anchors[i];
    const [x1, y1] = anchors[i + 1];
    const t = x1 === x0 ? 0 : (f - x0) / (x1 - x0);
    const base = m.row(y0 + (y1 - y0) * t);
    line.push(Math.round(base + (rand() - 0.5) * 2 * jitter));
  }
  return line;
}

/** A closed polygon stepping along `top` and returning along `bottom`. */
function steppedPath(top: number[], bottom: number[], x0: number, x1: number): string {
  const d: string[] = [`M${x0} ${top[x0]}`];
  for (let x = x0; x < x1; x++) {
    d.push(`H${x + 1}`);
    if (x + 1 < x1) d.push(`V${top[x + 1]}`);
  }
  d.push(`V${bottom[x1 - 1]}`);
  for (let x = x1 - 1; x > x0; x--) {
    d.push(`H${x}`);
    d.push(`V${bottom[x - 1]}`);
  }
  d.push(`H${x0}`, 'Z');
  return d.join('');
}

/** A circle quantised onto the grid, as one stepped outline. */
function discPath(cx: number, cy: number, r: number): string {
  const top = Math.ceil(cy - r);
  const bot = Math.floor(cy + r);
  if (bot < top) return '';
  const edges: { x0: number; x1: number }[] = [];
  for (let y = top; y <= bot; y++) {
    const h = Math.sqrt(Math.max(0, r * r - (y - cy) * (y - cy)));
    const w = Math.max(1, Math.round(h * 2));
    const x0 = Math.round(cx - w / 2);
    edges.push({ x0, x1: x0 + w });
  }
  const right: string[] = [];
  const left: string[] = [];
  edges.forEach((e, i) => {
    const y = top + i;
    right.push(`L${e.x1} ${y}`, `L${e.x1} ${y + 1}`);
    left.unshift(`L${e.x0} ${y + 1}`, `L${e.x0} ${y}`);
  });
  return `M${edges[0].x0} ${top}` + right.join('') + left.join('') + 'Z';
}

// ─── composition ───────────────────────────────────────────────────────────

const FAR: Anchor[] = [
  [0, 0.46], [0.09, 0.30], [0.17, 0.42], [0.27, 0.23], [0.36, 0.39],
  [0.45, 0.47], [0.56, 0.52], [0.69, 0.54], [0.81, 0.36], [0.91, 0.45], [1, 0.50],
];
const MID: Anchor[] = [
  [0, 0.58], [0.08, 0.44], [0.19, 0.53], [0.30, 0.36], [0.41, 0.50],
  [0.52, 0.45], [0.63, 0.55], [0.73, 0.50], [0.86, 0.38], [0.95, 0.50], [1, 0.55],
];
const NEAR: Anchor[] = [
  [0, 0.74], [0.13, 0.66], [0.25, 0.71], [0.38, 0.63], [0.50, 0.65],
  [0.63, 0.57], [0.75, 0.47], [0.88, 0.40], [1, 0.44],
];
const SEA: Anchor[] = [
  [0, 0.86], [0.08, 0.80], [0.17, 0.89], [0.26, 0.82], [0.35, 0.90],
  [0.45, 0.83], [0.55, 0.78], [0.64, 0.87], [0.74, 0.81], [0.85, 0.88],
  [0.93, 0.82], [1, 0.86],
];

const SUN_X = 0.69;
const SUN_Y = 0.44;

type Palettes = {
  skyTop: string; skyLow: string; sun: string;
  far: string; mid: string; near: string; snow: string; sea: string; cloud: string;
};

/**
 * Where each element sits on the ramp.
 *
 * The sun and the horizon must not land close together or the sun vanishes
 * into the sky - the first version put them at 0.93 and 1.0 and drew a disc
 * nobody could see. Keeping the sky mid-toned leaves the top of the ramp to
 * the sun and the snow, which is what gives the scene any contrast at all.
 */
function colors(at: (t: number) => string, scheme: Scheme): Palettes {
  const dark = scheme === 'dark';
  return {
    skyTop: dark ? at(0.02) : at(0.34),
    skyLow: dark ? at(0.28) : at(0.60),
    sun: dark ? at(0.94) : at(1),
    // Distant ground is lighter: haze, not shading. Without it the layers
    // read as flat cut-outs rather than as depth.
    far: dark ? at(0.26) : at(0.52),
    mid: dark ? at(0.13) : at(0.34),
    near: dark ? at(0.05) : at(0.16),
    snow: dark ? at(0.64) : at(0.97),
    sea: dark ? at(0.19) : at(0.70),
    cloud: dark ? at(0.52) : at(0.93),
  };
}

function buildSky(rows: number, c: Palettes): Shape[] {
  const { horizon } = metrics(rows);
  const BANDS = 9;
  const out: Shape[] = [];
  for (let b = 0; b < BANDS; b++) {
    const y0 = Math.round((b / BANDS) * horizon);
    const y1 = b === BANDS - 1 ? rows : Math.round(((b + 1) / BANDS) * horizon);
    if (y1 <= y0) continue;
    out.push({
      d: `M0 ${y0}H${COLS}V${y1}H0Z`,
      fill: mix(c.skyTop, c.skyLow, b / (BANDS - 1)),
    });
  }
  return out;
}

function buildSun(rows: number, c: Palettes): Shape[] {
  const m = metrics(rows);
  const cx = SUN_X * COLS;
  const cy = m.row(SUN_Y);
  const out: Shape[] = [];
  for (const [r, o] of [[m.band * 0.42, 0.09], [m.band * 0.30, 0.13], [m.band * 0.19, 0.2]]) {
    const d = discPath(cx, cy, r);
    if (d) out.push({ d, fill: c.sun, o });
  }
  const core = discPath(cx, cy, m.band * 0.105);
  if (core) out.push({ d: core, fill: c.sun });
  return out;
}

/**
 * Ridges, snow and the cloud sea. Transparent above each skyline, so the sun
 * layer underneath shows through the gaps between peaks.
 */
function buildLand(rows: number, c: Palettes): Shape[] {
  const rand = mulberry32(SEED);
  const m = metrics(rows);
  const out: Shape[] = [];
  const floor = new Array(COLS).fill(rows);

  const layer = (anchors: Anchor[], fill: string, jitter: number, snowline: number | null) => {
    const line = ridge(anchors, m, jitter, rand);
    out.push({ d: steppedPath(line, floor, 0, COLS), fill });
    if (snowline === null) return;
    // Caps sit only on what clears the snowline, and the further a peak
    // clears it the further the snow runs down - the cheapest way to make a
    // ridge read as tall rather than as a sawtooth. Each unbroken run of
    // snowy columns becomes one path, so the caps have no seams either.
    const limit = m.row(snowline);
    const base = line.map(y =>
      y >= limit ? y : y + Math.max(1, Math.round((limit - y) * 0.45 + (rand() - 0.5) * 1.6)),
    );
    let x = 0;
    while (x < COLS) {
      if (line[x] >= limit) { x++; continue; }
      let end = x;
      while (end < COLS && line[end] < limit) end++;
      out.push({ d: steppedPath(line, base, x, end), fill: c.snow });
      x = end;
    }
  };

  layer(FAR, c.far, 0.9, 0.42);
  layer(MID, c.mid, 0.8, 0.48);
  layer(NEAR, c.near, 0.7, null);
  layer(SEA, c.sea, 1.4, null);
  return out;
}

// ─── drifting clouds ───────────────────────────────────────────────────────

type Sprite = { dx: number; dy: number; w: number }[];
const SMALL: Sprite = [{ dx: 1, dy: 0, w: 3 }, { dx: 0, dy: 1, w: 5 }];
const WIDE: Sprite = [{ dx: 2, dy: 0, w: 4 }, { dx: 0, dy: 1, w: 8 }, { dx: 2, dy: 2, w: 5 }];
const LONG: Sprite = [{ dx: 3, dy: 0, w: 5 }, { dx: 0, dy: 1, w: 11 }, { dx: 4, dy: 2, w: 5 }];

const BACK = [
  { s: SMALL, x: 0.06, y: 0.18 }, { s: SMALL, x: 0.33, y: 0.10 },
  { s: WIDE, x: 0.55, y: 0.26 }, { s: SMALL, x: 0.80, y: 0.15 },
  { s: WIDE, x: 0.18, y: 0.38 }, { s: SMALL, x: 0.68, y: 0.45 },
];
const FRONT = [
  { s: LONG, x: 0.03, y: 0.56 }, { s: WIDE, x: 0.38, y: 0.47 },
  { s: LONG, x: 0.66, y: 0.64 }, { s: SMALL, x: 0.90, y: 0.52 },
  { s: WIDE, x: 0.22, y: 0.70 },
];

type Px = { x: number; y: number; w: number };

/**
 * Clouds are laid out twice, one copy a full width to the right, and the
 * whole strip slides left by exactly one width. That is what makes the loop
 * seamless: the moment it snaps back, the second copy is sitting precisely
 * where the first one was.
 */
function buildClouds(set: typeof BACK, rows: number): Px[] {
  const { horizon } = metrics(rows);
  const px: Px[] = [];
  for (const copy of [0, COLS]) {
    for (const cl of set) {
      const ox = Math.round(cl.x * COLS) + copy;
      const oy = Math.round(cl.y * horizon);
      for (const part of cl.s) px.push({ x: ox + part.dx, y: oy + part.dy, w: part.w });
    }
  }
  return px;
}

function Shapes({ shapes }: { shapes: Shape[] }) {
  return (
    <>
      {shapes.map((sh, i) => (
        <Path key={i} d={sh.d} fill={sh.fill} opacity={sh.o ?? 1} />
      ))}
    </>
  );
}

// ─── component ─────────────────────────────────────────────────────────────

export function MountainScene({
  palette,
  scheme,
  style,
}: {
  palette: string[];
  scheme: Scheme;
  style?: ViewStyle;
}) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [reduceMotion, setReduceMotion] = useState(false);
  const drift = useRef(new Animated.Value(0)).current;
  const driftSlow = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then(v => { if (alive) setReduceMotion(v); });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { alive = false; sub?.remove?.(); };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      drift.setValue(0); driftSlow.setValue(0); glow.setValue(1);
      return;
    }
    const cycle = (v: Animated.Value, duration: number) =>
      Animated.loop(
        Animated.timing(v, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }),
      );
    const breathe = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 0.5, duration: 2800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 1, duration: 2800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    const a = cycle(drift, 58000);
    const b = cycle(driftSlow, 116000);
    a.start(); b.start(); breathe.start();
    return () => { a.stop(); b.stop(); breathe.stop(); };
  }, [drift, driftSlow, glow, reduceMotion]);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setSize(prev =>
      Math.abs(prev.w - width) < 1 && Math.abs(prev.h - height) < 1
        ? prev
        : { w: width, h: height },
    );
  };

  // ROWS follows the measured frame so that one grid cell is always square.
  const rows = size.w > 0 ? Math.max(12, Math.round((COLS * size.h) / size.w)) : 0;

  const scene = useMemo(() => {
    if (rows === 0) return null;
    const c = colors(makeRamp(palette), scheme);
    return {
      rows,
      sky: buildSky(rows, c),
      sun: buildSun(rows, c),
      land: buildLand(rows, c),
      back: buildClouds(BACK, rows),
      front: buildClouds(FRONT, rows),
      cloud: c.cloud,
    };
  }, [rows, palette, scheme]);

  const slide = (v: Animated.Value) => ({
    transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, -size.w] }) }],
  });

  const box = `0 0 ${COLS} ${scene?.rows ?? 1}`;
  const wideBox = `0 0 ${COLS * 2} ${scene?.rows ?? 1}`;
  const wide = { position: 'absolute' as const, left: 0, top: 0, width: size.w * 2, height: size.h };

  return (
    <View
      style={style}
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel="A pixel-art mountain range at sunrise, drawn in your palette"
    >
      {scene && (
        <>
          <Svg style={StyleSheet.absoluteFill} viewBox={box} preserveAspectRatio="none">
            <Shapes shapes={scene.sky} />
          </Svg>

          <Animated.View style={[StyleSheet.absoluteFill, { opacity: glow }]}>
            <Svg style={StyleSheet.absoluteFill} viewBox={box} preserveAspectRatio="none">
              <Shapes shapes={scene.sun} />
            </Svg>
          </Animated.View>

          <Animated.View style={[StyleSheet.absoluteFill, { opacity: 0.4 }, slide(driftSlow)]}>
            <Svg style={wide} viewBox={wideBox} preserveAspectRatio="none">
              {scene.back.map((p, i) => (
                <Rect key={i} x={p.x} y={p.y} width={p.w} height={1} fill={scene.cloud} />
              ))}
            </Svg>
          </Animated.View>

          <Animated.View style={[StyleSheet.absoluteFill, { opacity: 0.7 }, slide(drift)]}>
            <Svg style={wide} viewBox={wideBox} preserveAspectRatio="none">
              {scene.front.map((p, i) => (
                <Rect key={i} x={p.x} y={p.y} width={p.w} height={1} fill={scene.cloud} />
              ))}
            </Svg>
          </Animated.View>

          <Svg style={StyleSheet.absoluteFill} viewBox={box} preserveAspectRatio="none">
            <Shapes shapes={scene.land} />
          </Svg>
        </>
      )}
    </View>
  );
}
