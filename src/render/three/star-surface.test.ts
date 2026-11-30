import { describe, expect, it } from 'vitest';

import { clamp, plasmaColor, prominenceSlot, starDetail, starLightIntensity, starPalette, starSurfaceParams, starVariety } from './star-surface';

describe('clamp', () => {
  it('bounds below, within, and above', () => {
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(clamp(0.5, 0, 1)).toBe(0.5);
    expect(clamp(2, 0, 1)).toBe(1);
  });
});

describe('starSurfaceParams', () => {
  it('gives cool stars big high-contrast granules and prominent spots', () => {
    const cool = starSurfaceParams(3000);
    expect(cool.granulationScale).toBeCloseTo(2.5);
    expect(cool.granulationContrast).toBeCloseTo(1);
    expect(cool.spotIntensity).toBeCloseTo(0.6);
    expect(cool.limbDarkening).toBeCloseTo(0.5);
  });

  it('gives hot stars fine low-contrast mottling and weaker patches', () => {
    const hot = starSurfaceParams(10000);
    expect(hot.granulationScale).toBeCloseTo(6);
    expect(hot.granulationContrast).toBeCloseTo(0.6);
    expect(hot.spotIntensity).toBeCloseTo(0.3);
    expect(hot.limbDarkening).toBeCloseTo(0.75);
  });

  it('is monotonic in temperature across the range', () => {
    const cool = starSurfaceParams(3000);
    const mid = starSurfaceParams(6500);
    const hot = starSurfaceParams(10000);
    expect(mid.granulationScale).toBeGreaterThan(cool.granulationScale);
    expect(hot.granulationScale).toBeGreaterThan(mid.granulationScale);
    expect(mid.spotIntensity).toBeLessThan(cool.spotIntensity);
    expect(hot.spotIntensity).toBeLessThan(mid.spotIntensity);
  });

  it('clamps beyond the temperature range', () => {
    expect(starSurfaceParams(1000)).toEqual(starSurfaceParams(3000));
    expect(starSurfaceParams(50000)).toEqual(starSurfaceParams(10000));
  });
});

describe('plasmaColor', () => {
  it('goes from red-orange through yellow-orange to blue as the star gets hotter', () => {
    const [r3, g3, b3] = plasmaColor(3000);
    expect(r3).toBeGreaterThan(g3);
    expect(g3).toBeGreaterThan(b3);
    const sun = plasmaColor(5800);
    expect(sun[0]).toBeGreaterThan(sun[1]);
    expect(sun[1]).toBeGreaterThan(sun[2]);
    expect(sun[1]).toBeGreaterThan(g3);
    const hot = plasmaColor(10000);
    expect(hot[2]).toBeGreaterThan(hot[1]);
    expect(hot[1]).toBeGreaterThan(hot[0]);
  });

  it('blends smoothly between anchors and clamps outside them', () => {
    const lo = plasmaColor(5000);
    const hi = plasmaColor(5800);
    const mid = plasmaColor(5400);
    expect(mid[1]).toBeGreaterThan(lo[1]);
    expect(mid[1]).toBeLessThan(hi[1]);
    expect(plasmaColor(100)).toEqual(plasmaColor(3000));
    expect(plasmaColor(90000)).toEqual(plasmaColor(20000));
  });
});

describe('starPalette', () => {
  const look = { brightWhite: 0.3, colourDepth: 1, darkLevel: 0.3 };
  const sum = (c: readonly number[]) => c[0] + c[1] + c[2];

  it('keeps the hue of the temperature: a hot star stays blue, a cool one red', () => {
    const hot = starPalette(10000, look);
    expect(hot.mid[2]).toBeGreaterThan(hot.mid[0]);
    expect(hot.dark[2]).toBeGreaterThan(hot.dark[0]);
    const cool = starPalette(3000, look);
    expect(cool.mid[0]).toBeGreaterThan(cool.mid[2]);
    expect(cool.dark[0]).toBeGreaterThan(cool.dark[2]);
  });

  it('orders the tones dark < mid < bright in brightness', () => {
    for (const temperature of [3000, 5800, 10000]) {
      const palette = starPalette(temperature, look);
      expect(sum(palette.dark)).toBeLessThan(sum(palette.mid));
      expect(sum(palette.mid)).toBeLessThan(sum(palette.bright));
    }
  });

  it('has the dark tone follow darkLevel and the bright tone follow brightWhite', () => {
    const base = starPalette(5800, look);
    const darker = starPalette(5800, { ...look, darkLevel: 0.1 });
    expect(darker.dark[0]).toBeCloseTo(base.dark[0] / 3);
    expect(starPalette(5800, { ...look, brightWhite: 1 }).bright).toEqual([1, 1, 1]);
  });

  it('has colourDepth scale the saturation and stay within [0, 1]', () => {
    const grey = starPalette(5800, { ...look, colourDepth: 0 });
    expect(grey.mid[0]).toBeCloseTo(grey.mid[2]);
    const deep = starPalette(3000, { ...look, colourDepth: 3 });
    for (const c of deep.mid) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1);
    }
  });
});

describe('starDetail', () => {
  it('is 0 for a dot, 1 for a resolved disc, and smooth in between', () => {
    expect(starDetail(2.5, 6, 40)).toBe(0);
    expect(starDetail(6, 6, 40)).toBe(0);
    expect(starDetail(40, 6, 40)).toBe(1);
    expect(starDetail(500, 6, 40)).toBe(1);
    const mid = starDetail(23, 6, 40);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(starDetail(30, 6, 40)).toBeGreaterThan(starDetail(15, 6, 40));
  });

  it('degrades to a step when the range is empty', () => {
    expect(starDetail(5, 10, 10)).toBe(0);
    expect(starDetail(10, 10, 10)).toBe(1);
  });
});

describe('starVariety', () => {
  it('is in [0, 1), repeatable, and differs between stars', () => {
    const v = starVariety(1.2, 4.5e9);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
    expect(starVariety(1.2, 4.5e9)).toBe(v);
    expect(starVariety(0.9, 4.5e9)).not.toBe(v);
    expect(starVariety(1.2, 2e9)).not.toBe(v);
  });
});

describe('prominenceSlot', () => {
  const slots = Array.from({ length: 8 }, (_, i) => prominenceSlot(i));

  it('stays within its documented ranges', () => {
    for (const slot of slots) {
      expect(slot.angle).toBeGreaterThanOrEqual(0);
      expect(slot.angle).toBeLessThan(Math.PI * 2);
      expect(slot.halfWidth).toBeGreaterThanOrEqual(0.16);
      expect(slot.halfWidth).toBeLessThanOrEqual(0.28);
      expect(slot.height).toBeGreaterThanOrEqual(0.55);
      expect(slot.height).toBeLessThanOrEqual(1);
      expect(slot.phase).toBeGreaterThanOrEqual(0);
      expect(slot.phase).toBeLessThan(1);
      expect(slot.rate).toBeGreaterThan(0);
    }
  });

  it('spreads the loops round the disc instead of stacking them', () => {
    const angles = slots.map(slot => slot.angle).sort((x, y) => x - y);
    for (let i = 1; i < angles.length; i++)
      expect(angles[i] - angles[i - 1]).toBeGreaterThan(0.2);
  });

  it('is deterministic', () => {
    expect(prominenceSlot(3)).toEqual(prominenceSlot(3));
  });
});

describe('starLightIntensity', () => {
  it('returns the base for a Sun-luminosity star', () => {
    expect(starLightIntensity(1, 1.1)).toBeCloseTo(1.1);
  });

  it('dims for low luminosity and brightens for high, both clamped', () => {
    const dim = starLightIntensity(0.001, 1.1);
    const bright = starLightIntensity(1e5, 1.1);
    expect(dim).toBeLessThan(1.1);
    expect(bright).toBeGreaterThan(1.1);
    // Clamped to [0.6, 1.6]·base.
    expect(starLightIntensity(1e-30, 1.1)).toBeCloseTo(0.6 * 1.1);
    expect(starLightIntensity(1e30, 1.1)).toBeCloseTo(1.6 * 1.1);
  });

  it('is monotonic in luminosity', () => {
    expect(starLightIntensity(10, 1.1)).toBeGreaterThan(starLightIntensity(1, 1.1));
    expect(starLightIntensity(100, 1.1)).toBeGreaterThan(starLightIntensity(10, 1.1));
  });
});
