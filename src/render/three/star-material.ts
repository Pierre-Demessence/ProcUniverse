/**
 * Procedural star shading, in the false-colour look of ultraviolet
 * space-telescope Sun images (docs/decisions.md D9).
 *
 * Two TSL materials (WebGPU path, WebGL2 fallback), both fed from the star's
 * already-computed data so the universe stays byte-identical (purely visual):
 *
 * - the surface (`material`, on the star sphere): a domain-warped plasma field
 *   (large dark patches plus Voronoi granulation cells, slowly boiling) mapped
 *   through a dark / mid / bright colour ramp that follows the star's
 *   temperature. Only the brightest cells are lifted above the bloom threshold,
 *   so the dark and mid tones keep their detail instead of clipping to white.
 * - the corona (`corona`, a camera-facing sprite that is a child of the sphere,
 *   so it scales with it): an orange haze round the disc plus a few thin
 *   prominence loops that rise from the limb, drift and fade.
 *
 * All maths uses object-local positions and view-space quantities, never float32
 * world positions, so it holds up at close-up zoom.
 */

import type { StarLook } from './star-surface';

import { Vector3 } from 'three';
import { exp, fract, mix, mx_fractal_noise_float, mx_fractal_noise_vec3, mx_noise_float, mx_worley_noise_vec2, normalView, positionLocal, positionViewDirection, round, sin, smoothstep, sqrt, uniform, uv, vec3 } from 'three/tsl';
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
  const uPatchWeight = uniform(1.2);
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
  // Domain warp: the lookup point is pushed around by a coarse vector noise,
  // which turns blobs into swirls.
  const warp = mx_fractal_noise_vec3(positionLocal.mul(1.4).add(driftA), 3).mul(uSwirl);
  const warped = positionLocal.add(warp);
  // Large dark / bright patches.
  const patches = mx_fractal_noise_float(warped.mul(uCellScale.mul(0.45)).add(driftB), 4);
  // Granulation: Voronoi cells, bright inside and dark along the lanes between
  // them (second-nearest minus nearest feature distance is 0 on a lane).
  const worley = mx_worley_noise_vec2(warped.mul(uCellScale).add(driftB.mul(1.7)), 1);
  const lane = sqrt(worley.y).sub(sqrt(worley.x));
  const cells = smoothstep(0.02, 0.45, lane);

  // 0 = darkest plasma, 1 = brightest cell.
  const plasma = patches.mul(uPatchWeight).add(cells.sub(0.5).mul(uCellWeight)).mul(uContrast).add(0.5).clamp(0, 1);
  const ramp = mix(uDark, uMid, smoothstep(0, 0.5, plasma));
  const rampBright = mix(ramp, uBright, smoothstep(0.5, 1, plasma));
  // Lift only the brightest cells above the bloom threshold.
  const lifted = rampBright.mul(smoothstep(0.62, 0.95, plasma).mul(uLift).add(1));

  // Two incommensurate low frequencies → a subtle, non-repeating shimmer.
  const flicker = sin(uTime.mul(3.1)).mul(0.012).add(sin(uTime.mul(7.3)).mul(0.006)).add(1);
  // Redden toward the limb (more cool atmosphere along the sightline there).
  const tint = mix(vec3(1, 0.82, 0.6), vec3(1, 1, 1), mu.pow(0.6));

  // A distant star is a flat glare dot: the bright tone, lifted, so bloom turns it into a glow.
  const glare = uBright.mul(uLift.add(1));
  const surface = mix(glare, lifted, uDetail);

  const material = new MeshBasicNodeMaterial();
  material.colorNode = surface.mul(tint).mul(limb).mul(flicker);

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

  // Prominences: thin glowing arches that start at the limb, rise as they age,
  // drift slowly round the disc and fade, each on its own life cycle.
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
    const along = dTheta.div(slot.halfWidth).clamp(-1, 1);
    const hump = along.mul(along).oneMinus();
    const wobble = mx_noise_float(vec3(theta.mul(2.5).add(i * 3.1), uTime.mul(0.15), i * 1.7)).mul(0.14).add(1);
    // Distance to the arch measured across its line, not along the radius, so the steep feet are as thick as the top.
    const tilt = height.mul(2).mul(along.abs()).div(slot.halfWidth);
    const across = tilt.mul(tilt).add(1).sqrt();
    const thickness = uPromThickness.mul(hump.mul(0.5).add(0.6));
    const strand = (scale: number, thin: number) => {
      const d = r.sub(height.mul(hump).mul(wobble).mul(scale).add(1)).div(across).div(thickness.mul(thin));
      return exp(d.mul(d).negate());
    };
    const ends = smoothstep(0.82, 1, dTheta.div(slot.halfWidth).abs()).oneMinus();
    const enabled = uPromCount.sub(i).clamp(0, 1);
    loops = loops.add(strand(1, 1).add(strand(0.8, 0.7).mul(0.55)).mul(life).mul(ends).mul(enabled));
  }
  const loopColor = mix(uMid, uBright, 0.6).mul(uPromIntensity);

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
      uLimb.value = params.limbDarkening;
      uCellScale.value = params.granulationScale;
      uCellWeight.value = 0.9 * params.granulationContrast;
      uPatchWeight.value = 0.6 + 2 * params.spotIntensity;
    },
    setTime: (seconds) => {
      uTime.value = seconds;
    },
  };
}
