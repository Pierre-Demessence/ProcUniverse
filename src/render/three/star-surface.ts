/**
 * Pure, data-driven parameters for procedural star shading. Kept free of any Three.js / TSL import so it is
 * cheap to unit test and reusable; the TSL material in `star-material.ts` feeds
 * these values into the shader as uniforms.
 */

/** Temperature range (K) the surface params interpolate across (cool M → hot O). */
const TEMP_COOL = 3000;
const TEMP_HOT = 10000;

/** Most prominence loops the corona shader can draw (`StarLook.prominenceCount` is clamped to it). */
export const STAR_PROMINENCE_MAX = 8;

const TAU = Math.PI * 2;

/**
 * The artistic knobs of a star's look (docs/decisions.md D9), tuned by eye in
 * the planet lab; defaults live in `STAR_LOOK` (`config/render.ts`). Colours and
 * the cell pattern still derive from the star's temperature: these only scale
 * how bold the result is.
 */
export interface StarLook {
  /** How strongly the bright cells and the core are lifted above the bloom threshold (0 = none). */
  bloomLift: number;
  /** Surface boil speed multiplier (wall-clock time). */
  boilSpeed: number;
  /** Fraction of white mixed into the brightest cells. */
  brightWhite: number;
  /** Multiplies the temperature colour's saturation exponent: higher = deeper, more saturated hue. */
  colourDepth: number;
  /** Plasma contrast gain: 0 = flat colour, 1 = bold cells and patches. */
  contrast: number;
  /** Corona sprite half-size, in star radii. */
  coronaExtent: number;
  /** Brightness of the darkest plasma patches relative to the base colour. */
  darkLevel: number;
  /** On-screen star radius (px) at and above which the full surface and corona show. */
  detailFullPx: number;
  /** On-screen star radius (px) at and below which the star is a flat glare dot. */
  detailMinPx: number;
  /** Corona haze falloff: larger = tighter around the disc. */
  hazeFalloff: number;
  /** Corona haze brightness at the limb. */
  hazeIntensity: number;
  /** Prominence loops drawn (0 disables, at most `STAR_PROMINENCE_MAX`). */
  prominenceCount: number;
  /** Tallest prominence height, in star radii. */
  prominenceHeight: number;
  /** Prominence brightness. */
  prominenceIntensity: number;
  /** Prominence life-cycle speed multiplier. */
  prominenceSpeed: number;
  /** Prominence strand thickness, in star radii. */
  prominenceThickness: number;
  /** Domain-warp strength: how much the plasma swirls. */
  swirl: number;
}

/** RGB triple in [0, 1] (raw sRGB values: colour management is off). */
export type Rgb = readonly [number, number, number];

/** The three plasma tones a star's surface ramps between. */
export interface StarPalette {
  bright: Rgb;
  dark: Rgb;
  mid: Rgb;
}

/**
 * Temperature-driven surface look. Cooler stars have vigorous convection: large,
 * high-contrast granules and prominent starspots. Hotter stars have thin/absent
 * surface convection: finer, softer mottling and fewer, paler patches. Limb
 * darkening is a touch stronger on hotter stars.
 */
export interface StarSurfaceParams {
  /** Share of the plasma contrast that comes from the small granulation cells (0 = none, 1 = full). */
  granulationContrast: number;
  /** Granulation spatial frequency on the unit sphere: larger = finer cells. */
  granulationScale: number;
  /** Classic limb-darkening coefficient `u` in `I(μ)/I(0) = 1 − u(1 − μ)`. */
  limbDarkening: number;
  /** Share of the plasma contrast that comes from the large dark patches (0 = none, 1 = full). */
  spotIntensity: number;
}

/** Clamp `x` to `[lo, hi]`. */
export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** Apply `f` to each channel of `c`. */
function mapRgb(c: Rgb, f: (channel: number) => number): Rgb {
  return [f(c[0]), f(c[1]), f(c[2])];
}

/** Linear interpolation. */
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function fract(x: number): number {
  return x - Math.floor(x);
}

/** Map a star's effective temperature to its procedural surface parameters. */
export function starSurfaceParams(temperature: number): StarSurfaceParams {
  // 0 at the cool end, 1 at the hot end.
  const t = clamp((temperature - TEMP_COOL) / (TEMP_HOT - TEMP_COOL), 0, 1);
  return {
    granulationContrast: 1 - 0.4 * t,
    granulationScale: 2.5 + 3.5 * t,
    limbDarkening: 0.5 + 0.25 * t,
    spotIntensity: 0.6 - 0.3 * t,
  };
}

/**
 * Plasma colour (the "mid" tone) by effective temperature, in the false-colour
 * style of ultraviolet Sun images (D9): deep red-orange for red dwarfs, orange to
 * yellow-orange for K and G stars, pale yellow-white near 7500 K, then blue.
 * Real blackbody colours are nearly white from 5500 K up, which would leave no
 * hue to build the dark and bright tones from; the order of hues still follows
 * the blackbody curve (`blackbody.ts`), just more saturated.
 */
const PLASMA_ANCHORS: readonly { rgb: Rgb; t: number }[] = [
  { rgb: [1, 0.26, 0.05], t: 3000 },
  { rgb: [1, 0.42, 0.08], t: 4000 },
  { rgb: [1, 0.56, 0.12], t: 5000 },
  { rgb: [1, 0.66, 0.18], t: 5800 },
  { rgb: [1, 0.8, 0.38], t: 6500 },
  { rgb: [1, 0.93, 0.72], t: 7500 },
  { rgb: [0.72, 0.84, 1], t: 8500 },
  { rgb: [0.42, 0.6, 1], t: 10000 },
  { rgb: [0.25, 0.42, 1], t: 20000 },
];

/** The plasma "mid" colour for `temperature` (clamped to the anchor range). */
export function plasmaColor(temperature: number): Rgb {
  const first = PLASMA_ANCHORS[0];
  const last = PLASMA_ANCHORS[PLASMA_ANCHORS.length - 1];
  if (temperature <= first.t)
    return first.rgb;
  if (temperature >= last.t)
    return last.rgb;
  const hiIndex = PLASMA_ANCHORS.findIndex(anchor => temperature <= anchor.t);
  const lo = PLASMA_ANCHORS[hiIndex - 1];
  const hi = PLASMA_ANCHORS[hiIndex];
  const f = (temperature - lo.t) / (hi.t - lo.t);
  return [lerp(lo.rgb[0], hi.rgb[0], f), lerp(lo.rgb[1], hi.rgb[1], f), lerp(lo.rgb[2], hi.rgb[2], f)];
}

/**
 * The dark, middle and bright plasma tones for a star, all in the hue of its
 * temperature. `mid` is `plasmaColor` with its saturation scaled by
 * `look.colourDepth`; `dark` is that hue squared (deeper) and dimmed by
 * `look.darkLevel`; `bright` is a lighter, less saturated tone of it.
 */
export function starPalette(temperature: number, look: Pick<StarLook, 'brightWhite' | 'colourDepth' | 'darkLevel'>): StarPalette {
  const base = plasmaColor(temperature);
  const grey = 0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2];
  const mid = mapRgb(base, c => clamp(grey + (c - grey) * look.colourDepth, 0, 1));
  const bright = mapRgb(mid, c => lerp(c ** 0.35, 1, look.brightWhite));
  const dark = mapRgb(mid, c => c * c * look.darkLevel);
  return { bright, dark, mid };
}

/**
 * How much surface and corona detail to show for a star whose disc has an
 * on-screen radius of `pxRadius`: 0 for a distant glare dot (flat and bright,
 * so it glows and does not shimmer), 1 once it is large enough to resolve.
 */
export function starDetail(pxRadius: number, minPx: number, fullPx: number): number {
  if (fullPx <= minPx)
    return pxRadius >= fullPx ? 1 : 0;
  const t = clamp((pxRadius - minPx) / (fullPx - minPx), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * A stable pseudo-random number in [0, 1) from a star's own data (mass and
 * age), so each star gets its own prominence layout without any generation
 * draw: the universe stays a pure function of the seed.
 */
export function starVariety(mass: number, age: number): number {
  return fract(Math.sin(mass * 12.9898 + age * 1e-9 * 78.233) * 43758.5453);
}

/** One prominence loop's fixed layout, from its index (deterministic low-discrepancy sequences). */
export interface ProminenceSlot {
  /** Base angle around the disc (radians, [0, 2π)). */
  angle: number;
  /** Slow angular drift (radians per second). */
  drift: number;
  /** Half-width of the arch in radians. */
  halfWidth: number;
  /** Height as a fraction of the tallest prominence ([0.55, 1]). */
  height: number;
  /** Life-cycle offset in [0, 1). */
  phase: number;
  /** Life-cycle rate (cycles per second at speed 1). */
  rate: number;
}

export function prominenceSlot(index: number): ProminenceSlot {
  return {
    angle: fract((index + 0.5) * 0.618033988749895) * TAU,
    drift: (fract(index * 0.43 + 0.1) - 0.5) * 0.02,
    halfWidth: 0.16 + 0.12 * fract(index * 0.7548776662 + 0.3),
    height: 0.55 + 0.45 * fract(index * 0.5698402909 + 0.1),
    phase: fract(index * 0.3247179572 + 0.5),
    rate: 0.025 * (0.7 + 0.6 * fract(index * 0.8191725134 + 0.2)),
  };
}

/**
 * Point-light intensity for a star of the given bolometric luminosity (L☉),
 * relative to a `base` (the Sun ≈ base). Luminosity spans many orders of
 * magnitude, so a raw factor would leave planets around dim stars black and
 * blow out bright ones; a gentle log map keeps every system readable while a
 * more luminous star still lights its planets visibly harder. Clamped to
 * `[0.6, 1.6]·base`.
 */
export function starLightIntensity(luminosity: number, base: number): number {
  const factor = 1 + 0.12 * Math.log10(Math.max(luminosity, 1e-6));
  return base * clamp(factor, 0.6, 1.6);
}
