/**
 * Pure helpers for the GD Studio full-length 320kbps audio provider
 * (Joox / NetEase / Kuwo / Kugou): duration estimation, VIP 30s trial detection,
 * SSRF-safe upstream CDN validation, and local stream route construction.
 */

export const ALLOWED_GD_SOURCES = ['joox', 'netease', 'kuwo', 'kugou'] as const;
export type GdStudioSource = (typeof ALLOWED_GD_SOURCES)[number];

export function isAllowedGdSource(raw: unknown): raw is GdStudioSource {
  return (
    typeof raw === 'string' &&
    (ALLOWED_GD_SOURCES as readonly string[]).includes(raw.trim().toLowerCase())
  );
}

/**
 * Estimates audio track duration in seconds from file byte size and nominal bitrate (kbps).
 * Returns 0 when either value is missing or non-positive.
 */
export function estimateAudioDurationSec(
  sizeBytes: number | undefined | null,
  bitrateKbps: number | undefined | null
): number {
  if (
    typeof sizeBytes !== 'number' ||
    !Number.isFinite(sizeBytes) ||
    sizeBytes <= 0 ||
    typeof bitrateKbps !== 'number' ||
    !Number.isFinite(bitrateKbps) ||
    bitrateKbps <= 0
  ) {
    return 0;
  }
  return Math.round((sizeBytes * 8) / (bitrateKbps * 1000));
}

/**
 * Rejects 30-second VIP trial clips returned by upstream music APIs when a full-length
 * song (>= 60s) is expected, preventing mid-song/truncated previews from slipping through.
 */
export function isTruncatedGdStreamSize(
  sizeBytes: number | undefined | null,
  bitrateKbps: number | undefined | null,
  expectedDurationSec: number | undefined | null
): boolean {
  const estSec = estimateAudioDurationSec(sizeBytes, bitrateKbps);
  if (estSec <= 0) return false;
  if (
    typeof expectedDurationSec === 'number' &&
    Number.isFinite(expectedDurationSec) &&
    expectedDurationSec >= 60
  ) {
    const minAcceptableSec = Math.min(55, expectedDurationSec * 0.52);
    return estSec < minAcceptableSec;
  }
  // Even without expected duration metadata, reject obvious 15s-35s VIP trials
  return estSec < 45;
}

/**
 * Validates that an upstream audio CDN URL resolved by GD Studio uses http/https
 * and targets a public host (blocking loopback, link-local, and RFC1918 private IPs).
 */
export function isSafeGdUpstreamAudioUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('[') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds the same-origin proxy path for streaming a verified GD Studio track
 * with Range/206 support and VIP-trial length verification.
 */
export function buildGdStreamProxyPath(
  source: GdStudioSource,
  trackId: string,
  expectedDurationSec?: number
): string {
  const qs = new URLSearchParams({
    source,
    id: trackId,
  });
  if (
    typeof expectedDurationSec === 'number' &&
    Number.isFinite(expectedDurationSec) &&
    expectedDurationSec >= 50
  ) {
    qs.set('dur', String(Math.round(expectedDurationSec)));
  }
  return `/api/spotify/stream/gd?${qs.toString()}`;
}
