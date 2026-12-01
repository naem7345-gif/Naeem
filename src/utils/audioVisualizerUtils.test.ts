import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createIdleBaseline,
  hasFrequencySignal,
  mapFrequencyDataToBars,
  smoothVisualizerLevels,
  updatePeakHold,
  computeEnergyMetrics,
  getNextVisualizerMode,
} from './audioVisualizerUtils';

test('createIdleBaseline generates calm bounded resting ticks', () => {
  const baseline = createIdleBaseline(12);
  assert.equal(baseline.length, 12);
  for (const v of baseline) {
    assert.ok(v >= 0.03 && v <= 0.1, `expected calm baseline value, got ${v}`);
  }
  // Center ticks are slightly taller than edge ticks
  assert.ok(baseline[5] > baseline[0]);
});

test('hasFrequencySignal distinguishes silent buffers from live audio', () => {
  assert.equal(hasFrequencySignal(new Uint8Array(64)), false);
  const live = new Uint8Array(64);
  live[8] = 42;
  assert.equal(hasFrequencySignal(live), true);
});

test('mapFrequencyDataToBars maps silent, bass-heavy, and full-scale FFT bins cleanly', () => {
  const silent = new Uint8Array(128);
  const silentBars = mapFrequencyDataToBars(silent, 24);
  assert.equal(silentBars.length, 24);
  assert.ok(silentBars.every((v) => v === 0));

  const fullScale = new Uint8Array(128).fill(255);
  const fullBars = mapFrequencyDataToBars(fullScale, 24);
  assert.equal(fullBars.length, 24);
  assert.ok(fullBars.every((v) => v > 0.9 && v <= 1));

  // Bass-only signal should concentrate energy in the lower bars
  const bassOnly = new Uint8Array(128);
  bassOnly[1] = 220;
  bassOnly[2] = 200;
  bassOnly[3] = 180;
  const bassBars = mapFrequencyDataToBars(bassOnly, 16);
  assert.ok(bassBars[0] > 0.6, `expected strong low bar, got ${bassBars[0]}`);
  assert.equal(bassBars[15], 0);
});

test('smoothVisualizerLevels rises faster on attack than it decays on release', () => {
  const rising = smoothVisualizerLevels([0, 0], [1, 1], { attack: 0.5, release: 0.1 });
  const falling = smoothVisualizerLevels([1, 1], [0, 0], { attack: 0.5, release: 0.1 });
  assert.equal(rising[0], 0.5);
  assert.equal(falling[0], 0.9);
  assert.ok(Math.abs(rising[0] - 0) > Math.abs(falling[0] - 1));
});

test('updatePeakHold captures upward peaks immediately and decays smoothly downward', () => {
  const jumped = updatePeakHold([0.2, 0.5], [0.8, 0.3], 0.05);
  assert.equal(jumped[0], 0.8);
  assert.ok(Math.abs(jumped[1] - 0.45) < 1e-6);

  const floorClamped = updatePeakHold([0.02], [0], 0.05);
  assert.equal(floorClamped[0], 0);
});

test('computeEnergyMetrics returns normalized average and peak', () => {
  assert.deepEqual(computeEnergyMetrics([]), { average: 0, peak: 0 });
  const metrics = computeEnergyMetrics([0.2, 0.8, 0.5, 0.1]);
  assert.ok(Math.abs(metrics.average - 0.4) < 1e-6);
  assert.equal(metrics.peak, 0.8);
});

test('getNextVisualizerMode toggles between bars and mirror', () => {
  assert.equal(getNextVisualizerMode('bars'), 'mirror');
  assert.equal(getNextVisualizerMode('mirror'), 'bars');
});
