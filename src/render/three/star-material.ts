/**
 * Procedural star shading, in the false-colour look of ultraviolet
 * space-telescope Sun images (docs/decisions.md D9).
 *
 * Two TSL materials (WebGPU path, WebGL2 fallback), both fed from the star's
 * already-computed data so the universe stays byte-identical (purely visual):
 *
 * - the surface (`material`, on the star sphere): layered plasma noise (dark
 *   starspot patches, medium mottling, thin bright filaments and a fine grain,
 *   slowly boiling) mapped through a dark / mid / bright colour ramp that
 *   follows the star's temperature, with a thin bright rim. Each layer fades
 *   out before it is finer than the screen can show. Only the hottest plasma
 *   is lifted toward the bloom threshold, so the rest keeps its detail.
 * - the corona (`corona`, a camera-facing sprite that is a child of the sphere,
 *   so it scales with it): an orange haze round the disc plus a few thin
 *   prominence loops that rise from the limb, drift and fade.
 *
 * All maths uses object-local positions and view-space quantities, never float32
 * world positions, so it holds up at close-up zoom.
 */

import type { Node } from 'three/webgpu';

import type { StarLook } from './star-surface';

import { Vector3 } from 'three';
import { exp, float, fract, fwidth, mix, mx_fractal_noise_float, mx_fractal_noise_vec3, mx_noise_float, mx_worley_noise_vec2, normalView, positionLocal, positionViewDirection, round, sin, smoothstep, sqrt, uniform, uv, vec3 } from 'three/tsl';
import { AdditiveBlending, MeshBasicNodeMaterial, Sprite, SpriteNodeMaterial } from 'three/webgpu';

import { clamp, prominenceSlot, STAR_PROMINENCE_MAX, starPalette, starSurfaceParams } from './star-surface';

const TAU = Math.PI * 2;

/** A star material plus the setters the renderer uses to drive it per frame. */
export interface StarMaterialHandle {
  /** The corona sprite: add it as a child of the star sphere mesh (it scales with it and ignores its spin). */
  corona: Sprite;
  material: MeshBasicNodeMaterial;
  dispose: () => void;
  /** 0 for a distant glare dot (flat, bright), 1 for a star large enough to show surface and corona. */
  setDetail: (detail: number) => void;
  /** Replace the look knobs (the lab does this live). */
  setLook: (look: StarLook) => void;
  /**
   * Assign the star being drawn: its temperature (which sets the colour ramp
   * and the cell pattern) and a stable [0, 1) `variety` that varies the
   * prominence layout per star.
   */
  setStar: (temperature: number, variety: number) => void;
  /**
   * Advance the wall-clock time (seconds) driving the boil, flicker and
   * prominences. Wall clock, not sim time, so pausing doesn't freeze the star and
   * time-warp doesn't strobe it.
   */
  setTime: (seconds: number) => void;
}

/**
 * Build the surface and corona materials for one star mesh (systems hold only a
 * few stars). The renderer calls `setStar` when (re)assigning a mesh and
 * `setTime` / `setDetail` every frame.
 */
export function createStarMaterial(initialLook: StarLook): StarMaterialHandle {
  let look = { ...initialLook };
  let paletteTemperature = Number.NaN;

  const uDark = uniform(new Vector3(0.3, 0.1, 0));
  const uMid = uniform(new Vector3(1, 0.6, 0.3));
  const uBright = uniform(new Vector3(1, 0.9, 0.6));
  const uTime = uniform(0);
  const uSeed = uniform(0);
  const uDetail = uniform(1);
  const uLimb = uniform(0.6);
  const uCellScale = uniform(4);
  const uCellWeight = uniform(0.9);
  const uPatchWeight = uniform(1);
  const uContrast = uniform(1);
  const uSwirl = uniform(0.6);
  const uBoil = uniform(1);
  const uLift = uniform(2.5);
  const uHaze = uniform(0.9);
  const uHazeFalloff = uniform(4.5);
  const uExtent = uniform(3);
  const uPromCount = uniform(5);
  const uPromHeight = uniform(0.45);
  const uPromIntensity = uniform(1.6);
  const uPromSpeed = uniform(1);
  const uPromThickness = uniform(0.02);

  const t = uTime.mul(uBoil);

  // ── Surface ────────────────────────────────────────────────────────────
  // μ = cos(angle between surface normal and view direction): ~1 at the disc
  // centre, ~0 at the limb. The view-dependent cue that makes a self-lit ball
  // look round.
  const mu = normalView.dot(positionViewDirection).clamp(0, 1);
  const limb = uLimb.mul(mu.oneMinus()).oneMinus();

  // Two slow, differently-directed drifts so the surface boils and shears
  // instead of sliding as one piece.
  const driftA = vec3(t.mul(0.045), t.mul(0.03), t.mul(-0.04));
  const driftB = vec3(t.mul(-0.06), t.mul(0.05), t.mul(0.035));
  // A slight domain warp keeps the patches irregular; a strong one melts them.
  const warp = mx_fractal_noise_vec3(positionLocal.mul(1.4).add(driftA), 2).mul(uSwirl);
  const warped = positionLocal.add(warp);

  // Sphere-local units per screen pixel: each layer fades out before
  // it gets finer than about two pixels, so a small star shows a calm surface
  // instead of shimmering noise.
  const perPixel = fwidth(positionLocal).length().max(1e-6);
  const resolved = (frequency: Node<'float'>): Node<'float'> => smoothstep(0.3, 0.7, perPixel.mul(frequency)).oneMinus();

  // Granulation: small bright convection cells with darker lanes, at two
  // scales laid over each other, plus a fine speckle. This grain is what makes
  // the surface read as a photo rather than a smooth blur.
  const granules = (frequency: Node<'float'>, drift: Node<'vec3'>): Node<'float'> => {
    const f = mx_worley_noise_vec2(warped.mul(frequency).add(drift), 1);
    return smoothstep(0, 0.9, sqrt(f.y).sub(sqrt(f.x))).sub(0.45).mul(resolved(frequency));
  };
  const coarseFreq = uCellScale.mul(10);
  const fineFreq = uCellScale.mul(24);
  const grain = granules(coarseFreq, driftB).mul(0.25).add(granules(fineFreq, driftA.mul(1.6)).mul(0.2)).add(mx_fractal_noise_float(warped.mul(coarseFreq).sub(driftA), 3).mul(0.7).mul(resolved(coarseFreq.mul(2)))).add(mx_fractal_noise_float(warped.mul(fineFreq.mul(2.2)), 2).mul(0.6).mul(resolved(fineFreq.mul(4.4))));
  // Broad brighter and dimmer regions.
  const regions = mx_fractal_noise_float(warped.mul(uCellScale.mul(0.9)).add(driftA), 4);
  // Darker starspot clusters: where they lie the grain turns dark brown.
  const spots = smoothstep(0.08, 0.5, mx_fractal_noise_float(warped.mul(uCellScale.mul(0.7)).sub(driftB), 3).negate()).mul(uPatchWeight);

  // Heat: 0 = coolest plasma, 1 = hottest. Mostly in the bright half, as in the
  // ultraviolet photos; the grain carries more contrast inside the spots.
  const heat = regions.mul(0.45).add(grain.mul(uCellWeight).mul(spots.mul(0.6).add(1))).add(0.66).sub(spots.mul(0.2));
  const plasma = mix(float(0.66), heat, uContrast).clamp(0, 1.2);
  const ramp = mix(uDark, uMid, smoothstep(0, 0.55, plasma));
  const rampBright = mix(ramp, uBright, smoothstep(0.55, 1, plasma));
  // Only the hottest plasma is lifted toward the bloom threshold.
  const lifted = rampBright.mul(smoothstep(0.85, 1.15, plasma).mul(uLift).add(1));

  // Two incommensurate low frequencies → a subtle, non-repeating shimmer.
  const flicker = sin(uTime.mul(3.1)).mul(0.012).add(sin(uTime.mul(7.3)).mul(0.006)).add(1);
  // A bright edge, as in the ultraviolet photos: the plasma brightens toward
  // the limb and ends in a thin hot rim.
  const edge = mu.oneMinus();
  const rim = uBright.mul(edge.pow(10).mul(1.8));

  // A distant star is a flat glare dot: the bright tone, lifted, so bloom turns it into a glow.
  const glare = uBright.mul(uLift.add(1));
  const surface = mix(glare, lifted.mul(limb).add(rim), uDetail);

  const material = new MeshBasicNodeMaterial();
  material.colorNode = surface.mul(flicker);

  // ── Corona (sprite, camera-facing) ─────────────────────────────────────
  // Plane coordinates in star radii, centred on the star.
  const plane = uv().sub(0.5).mul(uExtent.mul(2));
  const r = plane.length();
  const theta = plane.y.atan(plane.x);

  // Haze: a tight and a broad exponential glow outside the limb. Inside the
  // disc the sphere hides it (depth test), so `r` is simply floored at 1.
  const outside = r.max(1).sub(1);
  const falloff = exp(outside.mul(uHazeFalloff).negate()).mul(0.62).add(exp(outside.mul(uHazeFalloff).mul(0.3).negate()).mul(0.38));
  const reach = smoothstep(uExtent.mul(0.55), uExtent, r).oneMinus();
  // A little slow angular mottling so the halo is not a perfect ring.
  const dir = plane.div(r.max(1e-4));
  const mottle = mx_noise_float(vec3(dir.mul(1.8), t.mul(0.12))).mul(0.25).add(1);
  const haze = uMid.mul(uHaze).mul(falloff).mul(reach).mul(mottle);

  // Prominences: wispy bundles of thin, leaning strands that rise from the
  // limb, drift slowly round the disc and fade, each on its own life cycle.
  let loops = r.mul(0);
  for (let i = 0; i < STAR_PROMINENCE_MAX; i++) {
    const slot = prominenceSlot(i);
    const angle = uSeed.mul(TAU).add(slot.angle).add(uTime.mul(slot.drift));
    const phase = fract(uTime.mul(uPromSpeed).mul(slot.rate).add(slot.phase).add(uSeed.mul(3.7 + i)));
    const bell = sin(phase.mul(Math.PI));
    const life = bell.mul(bell);
    const height = uPromHeight.mul(slot.height).mul(phase.mul(0.7).add(0.3));
    const turn = theta.sub(angle);
    const dTheta = turn.sub(round(turn.mul(1 / TAU)).mul(TAU));
    const wobble = mx_noise_float(vec3(theta.mul(2.5).add(i * 3.1), uTime.mul(0.15), i * 1.7)).mul(0.14).add(1);
    // Fibres: each strand breaks up along its length, so the bundle reads as wisps.
    const fibre = (k: number) => mx_noise_float(vec3(dTheta.mul(18).add(k * 7.3 + i), r.mul(6), uTime.mul(0.1))).mul(0.9).add(0.5).clamp(0, 1);
    // Each strand has its own feet (shifted along the limb), height and lean,
    // so the bundle fans out instead of stacking as concentric arcs.
    const strand = (k: number, scale: number, shift: number, lean: number) => {
      const shifted = dTheta.div(slot.halfWidth).add(shift);
      const along = shifted.clamp(-1, 1);
      const hump = along.mul(along).oneMinus().mul(along.mul(lean).add(1));
      // Distance to the arch measured across its line, not along the radius, so the steep feet are as thick as the top.
      const tilt = height.mul(scale).mul(2).mul(along.abs()).div(slot.halfWidth);
      const across = tilt.mul(tilt).add(1).sqrt();
      const d = r.sub(height.mul(hump).mul(wobble).mul(scale).add(1)).div(across).div(uPromThickness);
      // Fade before the clamp, or the clamped feet draw a line along the limb.
      const inside = smoothstep(0.8, 1, shifted.abs()).oneMinus();
      return exp(d.mul(d).negate()).mul(fibre(k)).mul(inside);
    };
    const side = i % 2 === 0 ? 1 : -1;
    const bundle = strand(0, 1, 0, 0.5 * side)
      .add(strand(1, 0.85, 0.12, 0.7 * side).mul(0.8))
      .add(strand(2, 0.7, -0.1, 0.3 * side).mul(0.7))
      .add(strand(3, 0.92, 0.25, 0.9 * side).mul(0.55))
      .add(strand(4, 0.55, -0.22, 0.6 * side).mul(0.5));
    const ends = smoothstep(0.75, 1, dTheta.div(slot.halfWidth).abs()).oneMinus();
    const enabled = uPromCount.sub(i).clamp(0, 1);
    loops = loops.add(bundle.mul(life).mul(ends).mul(enabled));
  }
  // Pale, as hot thin gas over a dark sky.
  const loopColor = mix(uBright, vec3(1, 1, 1), 0.35).mul(uPromIntensity);

  const corona = new SpriteNodeMaterial({ blending: AdditiveBlending, depthWrite: false, transparent: true });
  corona.colorNode = haze.add(loopColor.mul(loops)).mul(uDetail);
  const sprite = new Sprite(corona);
  // Drawn after the opaque sphere; the depth test clips the haze at the disc.
  sprite.renderOrder = 3;

  function applyLook(): void {
    uContrast.value = look.contrast;
    uSwirl.value = look.swirl;
    uBoil.value = look.boilSpeed;
    uLift.value = look.bloomLift;
    uHaze.value = look.hazeIntensity;
    uHazeFalloff.value = Math.max(look.hazeFalloff, 0.01);
    uExtent.value = Math.max(look.coronaExtent, 1.01);
    uPromCount.value = clamp(look.prominenceCount, 0, STAR_PROMINENCE_MAX);
    uPromHeight.value = look.prominenceHeight;
    uPromIntensity.value = look.prominenceIntensity;
    uPromSpeed.value = look.prominenceSpeed;
    uPromThickness.value = Math.max(look.prominenceThickness, 1e-3);
    sprite.scale.set(uExtent.value * 2, uExtent.value * 2, 1);
  }
  applyLook();

  return {
    corona: sprite,
    material,
    dispose: () => {
      material.dispose();
      corona.dispose();
    },
    setDetail: (detail) => {
      uDetail.value = detail;
      // A distant glare dot has no corona; skip its draw call.
      sprite.visible = detail > 0;
    },
    setLook: (next) => {
      look = { ...next };
      paletteTemperature = Number.NaN;
      applyLook();
    },
    setStar: (temperature, variety) => {
      uSeed.value = variety;
      if (temperature === paletteTemperature)
        return;
      paletteTemperature = temperature;
      const palette = starPalette(temperature, look);
      uDark.value.set(...palette.dark);
      uMid.value.set(...palette.mid);
      uBright.value.set(...palette.bright);
      const params = starSurfaceParams(temperature);
      // Weaker than the physical limb darkening: the ultraviolet-photo look keeps the edge bright.
      uLimb.value = params.limbDarkening * 0.6;
      uCellScale.value = params.granulationScale;
      uCellWeight.value = 0.9 * params.granulationContrast;
      uPatchWeight.value = clamp(0.4 + params.spotIntensity, 0, 1);
    },
    setTime: (seconds) => {
      uTime.value = seconds;
    },
  };
}
