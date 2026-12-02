import { describe, expect, it } from "vitest";

import {
  MARKER_BITS,
  MARKER_DICTIONARY,
  MARKER_PAD,
  MARKER_SIZE,
  PREDICT_AHEAD,
  fitAffine,
  fitField,
  fitSimilarity,
  markerCorners,
  markerSpots,
  predictAffine,
  type Affine,
  type Pair,
} from "@/game/markers";
import { SCREEN_H, SCREEN_W } from "@/game/world";
import { AR } from "@/vendor/aruco/aruco.js";

/** Paints the laptops' tracking squares into a picture, scaled and shifted like a camera would see them. */
function picture(k: number, ox: number, oy: number) {
  const W = 960;
  const H = 420;
  const data = new Uint8ClampedArray(W * H * 4).fill(200);
  const cell = MARKER_SIZE / 7;
  for (const side of [0, 1] as const) {
    for (const m of markerSpots(side)) {
      const bits = MARKER_BITS[m.id]!;
      const pad = MARKER_PAD;
      for (let py = Math.floor((m.y - pad) * k + oy); py < (m.y + MARKER_SIZE + pad) * k + oy; py++) {
        for (let px = Math.floor((m.x - pad) * k + ox); px < (m.x + MARKER_SIZE + pad) * k + ox; px++) {
          const cx = Math.floor(((px - ox) / k - m.x) / cell);
          const cy = Math.floor(((py - oy) / k - m.y) / cell);
          const outside = cx < 0 || cy < 0 || cx > 6 || cy > 6;
          const rim = cx === 0 || cy === 0 || cx === 6 || cy === 6;
          const white = outside || (!rim && bits[(cy - 1) * 5 + (cx - 1)] === "1");
          const i = (py * W + px) * 4;
          data[i] = data[i + 1] = data[i + 2] = white ? 255 : 0;
        }
      }
    }
  }
  return { width: W, height: H, data };
}

describe("tracking squares", () => {
  it("each screen has four squares inside it, one near each corner, mirrored between the screens", () => {
    for (const side of [0, 1] as const) {
      const spots = markerSpots(side);
      expect(spots).toHaveLength(4);
      const mid = side * SCREEN_W + SCREEN_W / 2;
      expect(spots.filter((m) => m.x < mid && m.y < SCREEN_H / 2)).toHaveLength(1);
      expect(spots.filter((m) => m.x > mid && m.y < SCREEN_H / 2)).toHaveLength(1);
      expect(spots.filter((m) => m.x < mid && m.y > SCREEN_H / 2)).toHaveLength(1);
      expect(spots.filter((m) => m.x > mid && m.y > SCREEN_H / 2)).toHaveLength(1);
      for (const m of spots) {
        expect(m.x).toBeGreaterThanOrEqual(side * SCREEN_W);
        expect(m.x + MARKER_SIZE).toBeLessThanOrEqual((side + 1) * SCREEN_W);
        expect(m.y + MARKER_SIZE).toBeLessThanOrEqual(SCREEN_H);
      }
    }
    expect(new Set([...markerSpots(0), ...markerSpots(1)].map((m) => m.id)).size).toBe(8);
  });

  it("a camera picture of the squares gives back where the desktops are", () => {
    const k = 0.34;
    const ox = 40;
    const oy = 60;
    const found = new AR.Detector({ dictionaryName: MARKER_DICTIONARY }).detect(picture(k, ox, oy));
    expect(found.map((m) => m.id).sort()).toEqual([...markerSpots(0), ...markerSpots(1)].map((m) => m.id).sort());
    const pairs: Pair[] = [];
    for (const m of found) {
      markerCorners(m.id)!.forEach(([wx, wy], i) => pairs.push({ wx, wy, px: m.corners[i]!.x, py: m.corners[i]!.y }));
    }
    const [a, b, c, d, e, f] = fitAffine(pairs)!;
    expect(a).toBeCloseTo(k, 2);
    expect(d).toBeCloseTo(k, 2);
    expect(Math.abs(b)).toBeLessThan(0.005);
    expect(Math.abs(c)).toBeLessThan(0.005);
    expect(Math.abs(e - ox)).toBeLessThan(2);
    expect(Math.abs(f - oy)).toBeLessThan(2);
  });

  it("one square alone is enough to place the field", () => {
    const corners = markerCorners(markerSpots(0)[0]!.id)!;
    const fit = fitAffine(corners.map(([wx, wy]) => ({ wx, wy, px: wx * 0.5 + 10, py: wy * 0.5 - 4 })))!;
    expect(fit[0]).toBeCloseTo(0.5, 5);
    expect(fit[4]).toBeCloseTo(10, 4);
    expect(fit[5]).toBeCloseTo(-4, 4);
  });

  it("points on one line cannot place the field", () => {
    expect(fitAffine([0, 1, 2, 3].map((i) => ({ wx: i, wy: i, px: i, py: i })))).toBeNull();
    expect(markerCorners(999)).toBeNull();
  });

  const view = (wx: number, wy: number, v: Affine) => ({ wx, wy, px: v[0] * wx + v[2] * wy + v[4], py: v[1] * wx + v[3] * wy + v[5] });
  const cornersOf = (ids: number[], v: Affine, noise = 0): Pair[] =>
    ids.flatMap((id) => markerCorners(id)!.map(([wx, wy], i) => {
      const p = view(wx, wy, v);
      // The camera misreads one corner of each square by `noise` pixels.
      return i === 2 ? { ...p, px: p.px + noise, py: p.py + noise } : p;
    }));
  const tilted: Affine = [0.42, 0.03, -0.05, 0.38, 120, 60];

  it("squares of both screens are one target: together they recover the tilt of the whole field", () => {
    const left = markerSpots(0).map((m) => m.id);
    const right = markerSpots(1).map((m) => m.id);
    const fit = fitField(cornersOf([...left, ...right], tilted))!;
    tilted.forEach((v, i) => expect(fit[i]).toBeCloseTo(v, 4));
    // One screen's four corners are enough for the tilt too.
    const one = fitField(cornersOf(left, tilted))!;
    tilted.forEach((v, i) => expect(one[i]).toBeCloseTo(v, 4));
  });

  it("one square alone gives a steady scale-turn-shift fit instead of guessing a tilt", () => {
    const id = markerSpots(0)[0]!.id;
    const straight: Affine = [0.5, 0, 0, 0.5, 10, -4];
    const noisy = cornersOf([id], straight, 1);
    const steady = fitField(noisy)!;
    const loose = fitAffine(noisy)!;
    // A point on the table at the far end of the field: the steady fit stays close, the loose one runs off.
    const at = (v: Affine) => view(2560, 660, v);
    const truth = at(straight);
    const errSteady = Math.hypot(at(steady).px - truth.px, at(steady).py - truth.py);
    const errLoose = Math.hypot(at(loose).px - truth.px, at(loose).py - truth.py);
    expect(errSteady).toBeLessThan(20);
    expect(errLoose).toBeGreaterThan(errSteady * 1.5);
    expect(steady[1]).toBeCloseTo(-steady[2], 9);
    expect(steady[0]).toBeCloseTo(steady[3], 9);
  });

  it("two squares in a row are not trusted for a tilt either", () => {
    const top = markerSpots(0).filter((m) => m.y < SCREEN_H / 2).map((m) => m.id);
    const fit = fitField(cornersOf(top, [0.5, 0, 0, 0.5, 0, 0], 0.4))!;
    expect(fit[0]).toBeCloseTo(fit[3], 9);
  });

  it("a fit that would mirror the screen is refused", () => {
    const ids = markerSpots(0).map((m) => m.id);
    const flipped = cornersOf(ids, [0.5, 0, 0, 0.5, 0, 0]).map((p, i, all) => (i % 4 === 0 ? { ...p, py: all[i + 3]!.py } : p));
    const fit = fitField(flipped)!;
    expect(fit[0] * fit[3] - fit[1] * fit[2]).toBeGreaterThan(0);
  });

  it("recovers a turned picture exactly with the scale-turn-shift fit", () => {
    const turned: Affine = [0.4, 0.3, -0.3, 0.4, 50, 20];
    const fit = fitSimilarity(cornersOf([markerSpots(1)[2]!.id], turned))!;
    turned.forEach((v, i) => expect(fit[i]).toBeCloseTo(v, 6));
    expect(fitSimilarity([{ wx: 1, wy: 1, px: 0, py: 0 }])).toBeNull();
  });

  it("carries the fit on along the phone's motion between camera pictures", () => {
    const a0: Affine = [0.5, 0, 0, 0.5, 100, 40];
    const a1: Affine = [0.5, 0, 0, 0.5, 112, 40];
    // Moving 12 px per 60 ms: 30 ms after the last picture it is 6 px further on.
    expect(predictAffine({ a: a0, t: 1000 }, { a: a1, t: 1060 }, 1090)[4]).toBeCloseTo(118);
    // At the moment of the picture, and with nothing to compare, it is the picture's own fit.
    expect(predictAffine({ a: a0, t: 1000 }, { a: a1, t: 1060 }, 1060)).toEqual(a1);
    expect(predictAffine(null, { a: a1, t: 1060 }, 1200)).toEqual(a1);
    // It never runs on for long, and old sightings say nothing about the motion now.
    const far = predictAffine({ a: a0, t: 1000 }, { a: a1, t: 1060 }, 9000)[4];
    expect(far).toBeLessThanOrEqual(112 + 12 * (Math.min(PREDICT_AHEAD, 90) / 60) + 1e-9);
    expect(predictAffine({ a: a0, t: 0 }, { a: a1, t: 1060 }, 1100)).toEqual(a1);
  });
});
