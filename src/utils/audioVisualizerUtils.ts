export type VisualizerMode = 'bars' | 'mirror';

export interface VisualizerSmoothingOptions {
  attack?: number;
  release?: number;
}

export interface VisualizerEnergyMetrics {
  average: number;
  peak: number;
}

/**
 * Returns a calm, understated resting baseline for the visualizer when paused or silent.
 */
export function createIdleBaseline(barCount: number): number[] {
  const count = Math.max(1, Math.floor(barCount));
  const out: number[] = new Array(count);
  const center = (count - 1) / 2;
  for (let i = 0; i < count; i += 1) {
    const dist = center > 0 ? Math.abs(i - center) / center : 0;
    // Slight subtle arch in the resting ticks (0.045 at edges, 0.085 at center)
    out[i] = Number((0.085 - dist * 0.04).toFixed(4));
  }
  return out;
}

/**
 * Checks whether raw FFT byte bins contain any non-zero audio energy.
 */
export function hasFrequencySignal(frequencyData: ArrayLike<number>): boolean {
  for (let i = 0; i < frequencyData.length; i += 1) {
    if ((frequencyData[i] ?? 0) > 1) {
      return true;
    }
  }
  return false;
}

/**
 * Maps linear Web Audio FFT byte bins (0-255) into perceptually weighted
 * spectrum bars normalized to [0, 1]. Uses a gentle logarithmic bin spread
 * so bass, vocal mids, and high-frequency sparkle occupy balanced bar widths.
 */
export function mapFrequencyDataToBars(
  frequencyData: ArrayLike<number>,
  barCount: number
): number[] {
  const count = Math.max(1, Math.floor(barCount));
  const totalBins = frequencyData.length;
  if (totalBins === 0) {
    return new Array(count).fill(0);
  }

  // Focus on the musically active ~82% of the Nyquist spectrum (skip extreme DC/ultrasonic roll-off)
  const minBin = totalBins > 16 ? 1 : 0;
  const maxBin = Math.max(minBin + 1, Math.floor(totalBins * 0.84));
  const usableSpan = Math.max(1, maxBin - minBin);

  const result: number[] = new Array(count);

  for (let i = 0; i < count; i += 1) {
    // Logarithmic-blended band edges for balanced bass/mid/treble representation
    const t0 = i / count;
    const t1 = (i + 1) / count;
    const curved0 = 0.35 * t0 + 0.65 * Math.pow(t0, 1.55);
    const curved1 = 0.35 * t1 + 0.65 * Math.pow(t1, 1.55);

    const startBin = Math.min(maxBin - 1, minBin + Math.floor(curved0 * usableSpan));
    const endBin = Math.min(
      maxBin,
      Math.max(startBin + 1, minBin + Math.ceil(curved1 * usableSpan))
    );

    let sum = 0;
    let maxVal = 0;
    let samples = 0;
    for (let b = startBin; b < endBin; b += 1) {
      const v = Math.max(0, Math.min(255, frequencyData[b] ?? 0));
      sum += v;
      if (v > maxVal) maxVal = v;
      samples += 1;
    }

    const avg = samples > 0 ? sum / samples : 0;
    // Blend peak & mean so percussive transients read crisply without jitter
    const blended = (avg * 0.58 + maxVal * 0.42) / 255;

    // Gentle high-frequency tilt compensation (natural music rolls off ~3dB/oct)
    const tilt = 0.94 + t0 * 0.24;
    // Subtle dynamic curve so quiet details remain visible while peaks stay crisp
    const shaped = Math.pow(Math.min(1, blended * tilt), 0.92);
    result[i] = Math.max(0, Math.min(1, shaped));
  }

  return result;
}

/**
 * Smoothly interpolates bar heights using asymmetric attack (snappy rise)
 * and release (fluid decay) coefficients.
 */
export function smoothVisualizerLevels(
  previous: readonly number[],
  target: readonly number[],
  options: VisualizerSmoothingOptions = {}
): number[] {
  const attack = Math.max(0.05, Math.min(1, options.attack ?? 0.42));
  const release = Math.max(0.02, Math.min(1, options.release ?? 0.16));
  const count = target.length;
  const out: number[] = new Array(count);

  for (let i = 0; i < count; i += 1) {
    const prev = Math.max(0, Math.min(1, previous[i] ?? 0));
    const next = Math.max(0, Math.min(1, target[i] ?? 0));
    const factor = next > prev ? attack : release;
    const blended = prev + (next - prev) * factor;
    out[i] = Math.max(0, Math.min(1, blended));
  }

  return out;
}

/**
 * Maintains studio peak-hold markers that jump instantly to new maxima
 * and drift downward smoothly when signal energy recedes.
 */
export function updatePeakHold(
  peaks: readonly number[],
  current: readonly number[],
  decayStep = 0.014
): number[] {
  const step = Math.max(0.001, decayStep);
  const out: number[] = new Array(current.length);

  for (let i = 0; i < current.length; i += 1) {
    const level = Math.max(0, Math.min(1, current[i] ?? 0));
    const prevPeak = Math.max(0, Math.min(1, peaks[i] ?? 0));
    const decayed = Math.max(0, prevPeak - step);
    out[i] = Math.max(level, decayed);
  }

  return out;
}

/**
 * Summarizes average and peak normalized energy across active spectrum bars.
 */
export function computeEnergyMetrics(levels: readonly number[]): VisualizerEnergyMetrics {
  if (levels.length === 0) {
    return { average: 0, peak: 0 };
  }
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < levels.length; i += 1) {
    const v = Math.max(0, Math.min(1, levels[i] ?? 0));
    sum += v;
    if (v > peak) peak = v;
  }
  return {
    average: sum / levels.length,
    peak,
  };
}

export function getNextVisualizerMode(mode: VisualizerMode): VisualizerMode {
  return mode === 'bars' ? 'mirror' : 'bars';
}
