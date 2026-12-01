/**
 * Pure helpers to detect truncated audio streams, recover premature EOF cutoffs,
 * and build cache-safe warm-up URLs so hover prefetching never poisons HTTP cache
 * with partial byte-range responses.
 */

export function isKnownPreviewStreamUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('p.scdn.co/mp3-preview') ||
    lower.includes('dzcdn.net') ||
    lower.includes('audio-ssl.itunes.apple.com') ||
    lower.includes('mzstatic.com') ||
    lower.includes('preview')
  );
}

/**
 * Detects when an allegedly full-length stream (e.g., SoundCloud or Saavn)
 * reports a severely truncated duration in <audio> metadata (such as 10s or 29s
 * for a 3-minute track), which indicates a half-fetched or corrupted response.
 */
export function isTruncatedFullStreamMetadata(
  actualDurationSec: number,
  expectedDurationSec: number,
  activeUrl: string | null | undefined
): boolean {
  if (!Number.isFinite(actualDurationSec) || actualDurationSec <= 0) return false;
  if (!Number.isFinite(expectedDurationSec) || expectedDurationSec < 60) return false;
  if (isKnownPreviewStreamUrl(activeUrl)) return false;

  const minAcceptableDuration = Math.max(45, expectedDurationSec * 0.68);
  return actualDurationSec < minAcceptableDuration;
}

export interface PrematureEndCheckInput {
  currentTimeSec: number;
  audioDurationSec: number;
  expectedDurationSec: number;
  activeUrl: string | null | undefined;
}

export type PrematureEndDecision = 'normal-end' | 'recover-premature-end';

/**
 * Determines whether an HTMLAudioElement `ended` event represents a genuine end
 * of track or a premature mid-track/half-fetched cutoff that must be recovered
 * rather than skipping to the next song.
 */
export function evaluatePrematureStreamEnd(
  input: PrematureEndCheckInput
): PrematureEndDecision {
  const { currentTimeSec, audioDurationSec, expectedDurationSec, activeUrl } = input;
  if (!activeUrl || !Number.isFinite(currentTimeSec) || currentTimeSec <= 3) {
    return 'normal-end';
  }

  // Case 1: Ended clearly before the browser's own reported audio.duration (mid-file TCP cut)
  if (
    Number.isFinite(audioDurationSec) &&
    audioDurationSec > 25 &&
    currentTimeSec < audioDurationSec - 3
  ) {
    return 'recover-premature-end';
  }

  // Case 2: Non-preview full-track stream whose reported duration shrank / truncated early
  // (e.g. stopped at 50% of a 3:20 song and fired ended with currentTime === audio.duration)
  if (
    !isKnownPreviewStreamUrl(activeUrl) &&
    Number.isFinite(expectedDurationSec) &&
    expectedDurationSec >= 60 &&
    currentTimeSec < expectedDurationSec * 0.78
  ) {
    return 'recover-premature-end';
  }

  return 'normal-end';
}

/**
 * Converts a SoundCloud stream URL into a dedicated server-side warm-up URL
 * (?warm=1) so warming kicks off full background stitching without writing a
 * partial 64KB response into the browser HTTP cache for the real audio URL.
 */
export function buildWarmPrefetchUrl(streamUrl: string): {
  url: string;
  useRangeHeader: boolean;
} {
  const trimmed = streamUrl.trim();
  if (
    trimmed.startsWith('/api/spotify/stream/sc?') ||
    trimmed.startsWith('/api/spotify/stream/gd?')
  ) {
    const sep = trimmed.includes('?') ? '&' : '?';
    return {
      url: trimmed.includes('warm=1') ? trimmed : `${trimmed}${sep}warm=1`,
      useRangeHeader: false,
    };
  }
  return {
    url: trimmed,
    useRangeHeader: true,
  };
}

/**
 * Ensures songs always start cleanly from 0:00 when starting fresh or switching
 * into a different provider/preview candidate, only preserving playback position
 * during a genuine mid-song failover (> 25s) between two full-length streams.
 */
export function computeCandidateFailoverSeekTime(
  savedTimeSec: number,
  promotedUrl: string | null | undefined
): number {
  if (!Number.isFinite(savedTimeSec) || savedTimeSec < 25) return 0;
  if (!promotedUrl || isKnownPreviewStreamUrl(promotedUrl)) return 0;
  return Math.floor(savedTimeSec);
}
