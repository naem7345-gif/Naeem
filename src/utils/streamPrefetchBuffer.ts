export interface TimeRangeSegment {
  start: number;
  end: number;
}

export interface TimeRangesLike {
  length: number;
  start: (index: number) => number;
  end: (index: number) => number;
}

export interface StreamPrefetchConfig {
  fallbackCount: number;
  lowBufferThresholdSec: number;
  stallWindowMs: number;
  stallCountThreshold: number;
  prolongedStallMs: number;
  slowStartupMs: number;
  minRemainingSec: number;
  prefetchRangeBytes: number;
}

export const STREAM_PREFETCH_DEFAULTS: StreamPrefetchConfig = {
  fallbackCount: 2,
  lowBufferThresholdSec: 5,
  stallWindowMs: 20_000,
  stallCountThreshold: 2,
  prolongedStallMs: 1_500,
  slowStartupMs: 2_200,
  minRemainingSec: 6,
  prefetchRangeBytes: 262_143,
};

export type InstabilityReason =
  | 'recovery_error'
  | 'prolonged_stall'
  | 'repeated_stalls'
  | 'slow_startup'
  | 'low_buffer';

export interface StreamHealthSnapshot {
  activeUrl: string | null;
  isPlaying: boolean;
  isOffline: boolean;
  usingSynthFallback: boolean;
  currentTime: number;
  duration: number;
  readyState: number;
  bufferedRanges: TimeRangeSegment[];
  recentStallTimestamps: number[];
  stallStartedAt: number | null;
  loadStartedAt: number | null;
  hasReachedCanPlay: boolean;
  hasRecoveryError: boolean;
  now: number;
}

export interface InstabilityAssessment {
  unstable: boolean;
  reason: InstabilityReason | null;
  bufferedAheadSec: number;
  recentStallCount: number;
}

export function extractTimeRanges(ranges: TimeRangesLike | null | undefined): TimeRangeSegment[] {
  if (!ranges || typeof ranges.length !== 'number' || ranges.length <= 0) {
    return [];
  }
  const out: TimeRangeSegment[] = [];
  for (let i = 0; i < ranges.length; i += 1) {
    try {
      const start = ranges.start(i);
      const end = ranges.end(i);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        out.push({ start, end });
      }
    } catch {
      // Ignore out-of-bounds range reads
    }
  }
  return out;
}

export function computeBufferedAheadSec(
  ranges: readonly TimeRangeSegment[],
  currentTime: number
): number {
  if (!ranges.length || !Number.isFinite(currentTime) || currentTime < 0) {
    return 0;
  }

  let bestEnd = currentTime;
  for (const seg of ranges) {
    if (seg.start <= currentTime + 0.5 && seg.end > bestEnd) {
      bestEnd = seg.end;
    }
  }
  return Math.max(0, bestEnd - currentTime);
}

export function pruneStallTimestamps(
  timestamps: readonly number[],
  now: number,
  windowMs: number = STREAM_PREFETCH_DEFAULTS.stallWindowMs
): number[] {
  const cutoff = now - windowMs;
  return timestamps.filter((ts) => Number.isFinite(ts) && ts >= cutoff && ts <= now + 1000);
}

export function isPrefetchableStreamUrl(url: string | undefined | null): url is string {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return false;
  }
  return (
    /^https?:\/\//i.test(trimmed) ||
    trimmed.startsWith('/api/spotify/stream/sc') ||
    trimmed.startsWith('/api/spotify/stream/proxy')
  );
}

export function selectNextFallbackCandidates(
  candidates: readonly string[],
  activeIndex: number,
  count: number = STREAM_PREFETCH_DEFAULTS.fallbackCount,
  excludeUrls?: ReadonlySet<string>
): string[] {
  if (!Array.isArray(candidates) || candidates.length === 0 || count <= 0) {
    return [];
  }
  const startIdx = Math.max(0, activeIndex + 1);
  if (startIdx >= candidates.length) {
    return [];
  }

  const activeUrl =
    activeIndex >= 0 && activeIndex < candidates.length ? candidates[activeIndex]?.trim() : null;
  const seen = new Set<string>();
  const windowCandidates: string[] = [];

  for (let i = startIdx; i < candidates.length && windowCandidates.length < count; i += 1) {
    const raw = candidates[i];
    if (!isPrefetchableStreamUrl(raw)) continue;
    const trimmed = raw.trim();
    if (trimmed === activeUrl || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    windowCandidates.push(trimmed);
  }

  if (!excludeUrls || excludeUrls.size === 0) {
    return windowCandidates;
  }
  return windowCandidates.filter((url) => !excludeUrls.has(url));
}

export function evaluateStreamInstability(
  snapshot: StreamHealthSnapshot,
  overrides?: Partial<StreamPrefetchConfig>
): InstabilityAssessment {
  const cfg: StreamPrefetchConfig = { ...STREAM_PREFETCH_DEFAULTS, ...overrides };
  const bufferedAheadSec = computeBufferedAheadSec(snapshot.bufferedRanges, snapshot.currentTime);
  const recentStalls = pruneStallTimestamps(
    snapshot.recentStallTimestamps,
    snapshot.now,
    cfg.stallWindowMs
  );

  if (
    snapshot.isOffline ||
    snapshot.usingSynthFallback ||
    !isPrefetchableStreamUrl(snapshot.activeUrl)
  ) {
    return {
      unstable: false,
      reason: null,
      bufferedAheadSec,
      recentStallCount: recentStalls.length,
    };
  }

  if (snapshot.hasRecoveryError) {
    return {
      unstable: true,
      reason: 'recovery_error',
      bufferedAheadSec,
      recentStallCount: recentStalls.length,
    };
  }

  if (
    snapshot.stallStartedAt !== null &&
    snapshot.now - snapshot.stallStartedAt >= cfg.prolongedStallMs
  ) {
    return {
      unstable: true,
      reason: 'prolonged_stall',
      bufferedAheadSec,
      recentStallCount: recentStalls.length,
    };
  }

  if (recentStalls.length >= cfg.stallCountThreshold) {
    return {
      unstable: true,
      reason: 'repeated_stalls',
      bufferedAheadSec,
      recentStallCount: recentStalls.length,
    };
  }

  if (
    snapshot.isPlaying &&
    !snapshot.hasReachedCanPlay &&
    snapshot.loadStartedAt !== null &&
    snapshot.now - snapshot.loadStartedAt >= cfg.slowStartupMs
  ) {
    return {
      unstable: true,
      reason: 'slow_startup',
      bufferedAheadSec,
      recentStallCount: recentStalls.length,
    };
  }

  const remainingSec =
    Number.isFinite(snapshot.duration) && snapshot.duration > 0
      ? Math.max(0, snapshot.duration - snapshot.currentTime)
      : Infinity;

  if (
    snapshot.isPlaying &&
    snapshot.hasReachedCanPlay &&
    remainingSec > cfg.minRemainingSec &&
    snapshot.readyState < 4 &&
    bufferedAheadSec < cfg.lowBufferThresholdSec
  ) {
    return {
      unstable: true,
      reason: 'low_buffer',
      bufferedAheadSec,
      recentStallCount: recentStalls.length,
    };
  }

  return {
    unstable: false,
    reason: null,
    bufferedAheadSec,
    recentStallCount: recentStalls.length,
  };
}

export interface PrefetchAudioLike {
  crossOrigin: string | null;
  preload: string;
  muted: boolean;
  volume: number;
  src: string;
  pause: () => void;
  load: () => void;
  removeAttribute: (name: string) => void;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export type PrefetchEntryStatus = 'loading' | 'ready' | 'failed';

interface PrefetchSlot {
  url: string;
  status: PrefetchEntryStatus;
  audio: PrefetchAudioLike | null;
  abortController: AbortController | null;
  cleanupListeners: () => void;
}

export interface StreamPrefetchBufferOptions {
  maxFallbackCount?: number;
  prefetchRangeBytes?: number;
  createAudio?: () => PrefetchAudioLike | null;
  fetchFn?: typeof fetch;
}

function defaultCreateAudio(): PrefetchAudioLike | null {
  if (typeof Audio === 'undefined') return null;
  return new Audio() as unknown as PrefetchAudioLike;
}

export class StreamPrefetchBuffer {
  private slots = new Map<string, PrefetchSlot>();
  private readonly maxFallbackCount: number;
  private readonly prefetchRangeBytes: number;
  private readonly createAudio: () => PrefetchAudioLike | null;
  private readonly fetchFn: typeof fetch | null;
  private disposed = false;

  constructor(options: StreamPrefetchBufferOptions = {}) {
    this.maxFallbackCount = options.maxFallbackCount ?? STREAM_PREFETCH_DEFAULTS.fallbackCount;
    this.prefetchRangeBytes =
      options.prefetchRangeBytes ?? STREAM_PREFETCH_DEFAULTS.prefetchRangeBytes;
    this.createAudio = options.createAudio ?? defaultCreateAudio;
    this.fetchFn =
      options.fetchFn ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  }

  public prefetchNextCandidates(
    candidates: readonly string[],
    activeIndex: number,
    count: number = this.maxFallbackCount
  ): string[] {
    if (this.disposed) return [];
    const tracked = new Set(this.slots.keys());
    const nextUrls = selectNextFallbackCandidates(candidates, activeIndex, count, tracked);
    for (const url of nextUrls) {
      this.startPrefetchSlot(url);
    }
    return nextUrls;
  }

  public getPrefetchedUrls(): string[] {
    return Array.from(this.slots.keys());
  }

  public getStatus(url: string): PrefetchEntryStatus | null {
    return this.slots.get(url)?.status ?? null;
  }

  public hasPrefetched(url: string): boolean {
    return this.slots.has(url);
  }

  public releaseUrl(url: string): void {
    const slot = this.slots.get(url);
    if (!slot) return;
    this.teardownSlot(slot);
    this.slots.delete(url);
  }

  public reset(): void {
    for (const slot of this.slots.values()) {
      this.teardownSlot(slot);
    }
    this.slots.clear();
  }

  public dispose(): void {
    this.disposed = true;
    this.reset();
  }

  private startPrefetchSlot(url: string): void {
    const audio = this.createAudio();
    const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;

    let cleanupListeners = () => {};
    const slot: PrefetchSlot = {
      url,
      status: 'loading',
      audio,
      abortController,
      cleanupListeners,
    };

    if (audio) {
      const onReady = () => {
        if (this.slots.get(url) === slot) {
          slot.status = 'ready';
        }
      };
      const onError = () => {
        if (this.slots.get(url) === slot && slot.status !== 'ready') {
          slot.status = 'failed';
        }
      };

      audio.addEventListener('loadeddata', onReady);
      audio.addEventListener('canplay', onReady);
      audio.addEventListener('error', onError);

      cleanupListeners = () => {
        audio.removeEventListener('loadeddata', onReady);
        audio.removeEventListener('canplay', onReady);
        audio.removeEventListener('error', onError);
      };
      slot.cleanupListeners = cleanupListeners;

      audio.crossOrigin = 'anonymous';
      audio.preload = 'auto';
      audio.muted = true;
      audio.volume = 0;
      audio.src = url;
      try {
        audio.load();
      } catch {
        // Ignore load errors in synthetic environments
      }
    }

    this.slots.set(url, slot);

    // Warm same-origin proxy / SoundCloud stream buffer cache with an initial range probe
    if (this.fetchFn && url.startsWith('/api/spotify/stream/')) {
      const headers = { Range: `bytes=0-${this.prefetchRangeBytes}` };
      void this.fetchFn(url, {
        method: 'GET',
        headers,
        signal: abortController?.signal,
      })
        .then((res) => {
          if (this.slots.get(url) !== slot) return;
          if (res.ok || res.status === 206) {
            slot.status = 'ready';
            // Drain body if small or cancel stream so connection closes cleanly
            void res.body?.cancel?.().catch(() => {});
          }
        })
        .catch(() => {
          // Audio element preloader remains active; ignore aborted/network errors
        });
    }
  }

  private teardownSlot(slot: PrefetchSlot): void {
    try {
      slot.abortController?.abort();
    } catch {
      // Ignore abort errors
    }
    try {
      slot.cleanupListeners();
    } catch {
      // Ignore cleanup errors
    }
    if (slot.audio) {
      try {
        slot.audio.pause();
        slot.audio.removeAttribute('src');
        slot.audio.load();
      } catch {
        // Ignore teardown errors
      }
    }
  }
}
