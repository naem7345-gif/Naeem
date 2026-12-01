import React, { useEffect, useRef, useState } from 'react';
import { audioEnhancer } from '../services/audioEnhancer';
import { soundEngine } from '../services/soundEngine';
import {
  VisualizerMode,
  computeEnergyMetrics,
  createIdleBaseline,
  getNextVisualizerMode,
  hasFrequencySignal,
  mapFrequencyDataToBars,
  smoothVisualizerLevels,
  updatePeakHold,
} from '../utils/audioVisualizerUtils';

interface AudioVisualizerCanvasProps {
  isPlaying: boolean;
  trackId?: string | null;
  isSynthFallback?: boolean;
  barCount?: number;
  compact?: boolean;
  className?: string;
  testId?: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
}

export const AudioVisualizerCanvas: React.FC<AudioVisualizerCanvasProps> = ({
  isPlaying,
  trackId = null,
  isSynthFallback = false,
  barCount = 24,
  compact = false,
  className = '',
  testId = 'player-audio-visualizer',
}) => {
  const [mode, setMode] = useState<VisualizerMode>('bars');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isPlayingRef = useRef(isPlaying);
  const isSynthFallbackRef = useRef(isSynthFallback);
  const modeRef = useRef<VisualizerMode>(mode);
  const levelsRef = useRef<number[]>(createIdleBaseline(barCount));
  const peaksRef = useRef<number[]>(new Array(barCount).fill(0));
  const freqBufferRef = useRef<Uint8Array<ArrayBuffer>>(
    new Uint8Array(new ArrayBuffer(128))
  );
  const rafIdRef = useRef<number | null>(null);
  const lastDrawTsRef = useRef<number>(0);
  const lastAttrSyncTsRef = useRef<number>(0);
  const sizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: compact ? 46 : 148,
    height: compact ? 20 : 34,
    dpr: 1,
  });

  isPlayingRef.current = isPlaying;
  isSynthFallbackRef.current = isSynthFallback;
  modeRef.current = mode;

  // Reset peak markers gently when switching tracks
  useEffect(() => {
    peaksRef.current = new Array(barCount).fill(0);
  }, [trackId, barCount]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const idleBaseline = createIdleBaseline(barCount);
    if (levelsRef.current.length !== barCount) {
      levelsRef.current = [...idleBaseline];
      peaksRef.current = new Array(barCount).fill(0);
    }

    const syncCanvasDimensions = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.round(rect.width || sizeRef.current.width));
      const height = Math.max(1, Math.round(rect.height || sizeRef.current.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (
        canvas.width !== Math.round(width * dpr) ||
        canvas.height !== Math.round(height * dpr)
      ) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      sizeRef.current = { width, height, dpr };
    };

    const renderFrame = (levels: readonly number[], peaks: readonly number[], active: boolean) => {
      const { width, height, dpr } = sizeRef.current;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      const padX = compact ? 1 : 6;
      const padY = compact ? 2 : 5;
      const innerW = Math.max(1, width - padX * 2);
      const innerH = Math.max(1, height - padY * 2);

      const count = levels.length;
      const gap = compact ? 1.5 : count >= 24 ? 2 : 2.5;
      const barWidth = Math.max(1.5, (innerW - gap * (count - 1)) / count);
      const totalContentW = barWidth * count + gap * (count - 1);
      const startX = padX + Math.max(0, (innerW - totalContentW) / 2);

      const currentMode = modeRef.current;

      // Subtle resting horizon guideline
      ctx.fillStyle = active ? 'rgba(72, 217, 144, 0.14)' : 'rgba(255, 255, 255, 0.06)';
      if (currentMode === 'mirror') {
        ctx.fillRect(startX, Math.round(height / 2) - 0.5, totalContentW, 1);
      } else if (!compact) {
        ctx.fillRect(startX, height - padY + 1, totalContentW, 1);
      }

      // Active studio emerald gradient vs muted idle metallic gray
      const barGrad = ctx.createLinearGradient(0, padY, 0, height - padY);
      if (active) {
        barGrad.addColorStop(0, '#9AF5C7');
        barGrad.addColorStop(0.38, '#48D990');
        barGrad.addColorStop(1, '#22995E');
      } else {
        barGrad.addColorStop(0, 'rgba(166, 176, 181, 0.34)');
        barGrad.addColorStop(1, 'rgba(114, 126, 132, 0.2)');
      }

      for (let i = 0; i < count; i += 1) {
        const level = Math.max(0, Math.min(1, levels[i] ?? 0));
        const x = startX + i * (barWidth + gap);
        const radius = Math.min(barWidth / 2, 2.5);

        ctx.fillStyle = barGrad;

        if (currentMode === 'mirror') {
          const halfH = Math.max(1.5, level * (innerH * 0.5));
          const centerY = height / 2;
          drawRoundedRect(ctx, x, centerY - halfH, barWidth, halfH * 2, radius);
        } else {
          const barH = Math.max(2, level * innerH);
          const y = height - padY - barH;
          drawRoundedRect(ctx, x, y, barWidth, barH, radius);

          // Crisp floating peak-hold cap in full desktop bars mode
          if (!compact && active) {
            const peak = peaks[i] ?? 0;
            if (peak > 0.12 && peak > level + 0.03) {
              const peakY = Math.max(padY, height - padY - peak * innerH - 1.5);
              ctx.fillStyle = 'rgba(244, 246, 247, 0.62)';
              drawRoundedRect(ctx, x, peakY, barWidth, 1.6, 0.8);
            }
          }
        }
      }

      ctx.restore();
    };

    const tick = (ts: number) => {
      rafIdRef.current = null;

      // Throttle gently for reduced-motion preference (~8fps) while keeping normal mode at 60fps
      if (prefersReducedMotion && ts - lastDrawTsRef.current < 120) {
        if (isPlayingRef.current) {
          rafIdRef.current = window.requestAnimationFrame(tick);
        }
        return;
      }
      lastDrawTsRef.current = ts;

      const playing = isPlayingRef.current;
      let targetLevels = idleBaseline;
      let liveSignal = false;

      if (playing) {
        const binCount = Math.max(32, audioEnhancer.getFrequencyBinCount());
        if (freqBufferRef.current.length !== binCount) {
          freqBufferRef.current = new Uint8Array(new ArrayBuffer(binCount));
        }

        const bins = freqBufferRef.current;
        let hasReader = false;

        if (isSynthFallbackRef.current) {
          hasReader = soundEngine.getFrequencyData(bins);
        } else {
          hasReader = audioEnhancer.getFrequencyData(bins);
          if (!hasReader) {
            audioEnhancer.resume();
            hasReader = soundEngine.getFrequencyData(bins);
          }
        }

        if (hasReader && hasFrequencySignal(bins)) {
          liveSignal = true;
          targetLevels = mapFrequencyDataToBars(bins, barCount);
        } else {
          // Audio stream is loading or in a silent passage: keep resting baseline smoothly
          targetLevels = idleBaseline;
        }
      }

      const nextLevels = smoothVisualizerLevels(levelsRef.current, targetLevels, {
        attack: prefersReducedMotion ? 0.2 : 0.48,
        release: prefersReducedMotion ? 0.14 : 0.18,
      });
      const nextPeaks = updatePeakHold(
        peaksRef.current,
        playing && liveSignal ? nextLevels : new Array(barCount).fill(0),
        0.014
      );

      levelsRef.current = nextLevels;
      peaksRef.current = nextPeaks;

      renderFrame(nextLevels, nextPeaks, playing && liveSignal);

      // Update DOM data attributes infrequently without triggering React re-renders
      if (containerRef.current && ts - lastAttrSyncTsRef.current >= 140) {
        lastAttrSyncTsRef.current = ts;
        const { peak } = computeEnergyMetrics(nextLevels);
        containerRef.current.setAttribute(
          'data-visualizer-state',
          playing ? 'active' : 'idle'
        );
        containerRef.current.setAttribute(
          'data-visualizer-signal',
          liveSignal ? 'live' : 'quiet'
        );
        containerRef.current.setAttribute('data-visualizer-peak', peak.toFixed(2));
      }

      // Stop animation loop once paused and smoothly settled to idle baseline
      let maxDelta = 0;
      for (let i = 0; i < nextLevels.length; i += 1) {
        const diff = Math.abs(nextLevels[i] - idleBaseline[i]);
        if (diff > maxDelta) maxDelta = diff;
      }

      if (playing || maxDelta > 0.004) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        levelsRef.current = [...idleBaseline];
        peaksRef.current = new Array(barCount).fill(0);
        renderFrame(levelsRef.current, peaksRef.current, false);
        if (containerRef.current) {
          containerRef.current.setAttribute('data-visualizer-state', 'idle');
          containerRef.current.setAttribute('data-visualizer-signal', 'quiet');
          containerRef.current.setAttribute('data-visualizer-peak', '0.00');
        }
      }
    };

    syncCanvasDimensions();
    renderFrame(levelsRef.current, peaksRef.current, false);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        syncCanvasDimensions();
        renderFrame(levelsRef.current, peaksRef.current, isPlayingRef.current);
      });
      observer.observe(canvas);
    }

    rafIdRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      observer?.disconnect();
    };
  }, [isPlaying, mode, barCount, compact]);

  if (compact) {
    return (
      <div
        ref={containerRef}
        data-testid={testId}
        data-visualizer-state={isPlaying ? 'active' : 'idle'}
        data-visualizer-mode={mode}
        data-visualizer-peak="0.00"
        aria-hidden="true"
        className={`relative flex items-center justify-center overflow-hidden ${className}`}
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid={testId}
      data-visualizer-state={isPlaying ? 'active' : 'idle'}
      data-visualizer-mode={mode}
      data-visualizer-peak="0.00"
      className={`relative shrink-0 ${className}`}
    >
      <button
        type="button"
        onClick={() => setMode((prev) => getNextVisualizerMode(prev))}
        aria-label={`Audio frequency visualizer (${mode === 'bars' ? 'Spectrum bars' : 'Mirrored wave'}). Click to switch style.`}
        title={
          mode === 'bars'
            ? 'Live frequency spectrum — click for mirrored wave'
            : 'Mirrored wave — click for frequency bars'
        }
        className={`btn-fx-soft group relative block w-full h-full rounded-[9px] border overflow-hidden cursor-pointer ${
          isPlaying
            ? 'bg-[#0E1519]/90 border-[#48D990]/20 hover:border-[#48D990]/38'
            : 'bg-white/[0.025] border-white/[0.07] hover:border-white/[0.14]'
        }`}
      >
        <canvas ref={canvasRef} className="block w-full h-full" />
      </button>
    </div>
  );
};
