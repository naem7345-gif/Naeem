import {
  isKnownPreviewStreamUrl,
  isTruncatedFullStreamMetadata,
} from './streamTruncationHelpers';

export interface CachedStreamCandidateEntry {
  urls: string[];
  expiresAt: number;
  hasFullLength: boolean;
}

const DEAD_LEGACY_HOST_PATTERNS = ['headphonix2.vercel.app'];

export const CLIENT_CACHE_TTL_MS = {
  previewOnly: 2 * 60 * 1000,
  signedFullLength: 12 * 60 * 1000,
  stableFullLength: 25 * 60 * 1000,
} as const;

/**
 * Flags legacy or permanently broken stream origins that should never be
 * short-circuited or appended as playback fallbacks.
 */
export function isDeadLegacyStreamUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.trim().toLowerCase();
  return DEAD_LEGACY_HOST_PATTERNS.some((host) => lower.includes(host));
}

/**
 * Flags the indirect `/api/spotify/stream?...` 302-redirect wrapper endpoint
 * (as distinct from concrete `/api/spotify/stream/{sc,gd,proxy}` routes).
 */
export function isIndirectStreamResolverUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  return /^\/api\/spotify\/stream(\?|$)/i.test(trimmed);
}

/**
 * Checks whether a value is a syntactically playable, non-dead stream URL.
 */
export function isPlayableStreamCandidateUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || isDeadLegacyStreamUrl(trimmed)) return false;
  return (
    /^https?:\/\//i.test(trimmed) ||
    /^blob:/i.test(trimmed) ||
    trimmed.startsWith('/api/spotify/stream/sc') ||
    trimmed.startsWith('/api/spotify/stream/gd') ||
    trimmed.startsWith('/api/spotify/stream/proxy') ||
    isIndirectStreamResolverUrl(trimmed)
  );
}

/**
 * Checks whether a value is a concrete playable URL (not the indirect 302 wrapper).
 */
export function isConcretePlayableStreamUrl(url: unknown): url is string {
  return isPlayableStreamCandidateUrl(url) && !isIndirectStreamResolverUrl(url);
}

/**
 * Returns true if the URL is a concrete full-length audio stream rather than a
 * 30-second preview clip or indirect resolver redirect.
 */
export function isFullLengthStreamCandidate(url: string | null | undefined): boolean {
  return isConcretePlayableStreamUrl(url) && !isKnownPreviewStreamUrl(url);
}

/**
 * Returns true if at least one candidate in the list is a concrete full-length stream.
 */
export function hasFullLengthStreamCandidate(urls: readonly string[]): boolean {
  return urls.some((u) => isFullLengthStreamCandidate(u));
}

/**
 * Determines whether `resolveTrackStreamCandidates` may safely short-circuit
 * without calling `/api/spotify/stream/url`.
 *
 * Only concrete, non-dead full-length streams may short-circuit (unless the
 * track's known catalog duration is genuinely under 60 seconds).
 */
export function canShortCircuitDirectStreamUrl(
  url: string | null | undefined,
  expectedDurationSec?: number
): boolean {
  if (!isConcretePlayableStreamUrl(url)) return false;
  if (!isKnownPreviewStreamUrl(url)) return true;

  return (
    typeof expectedDurationSec === 'number' &&
    Number.isFinite(expectedDurationSec) &&
    expectedDurationSec > 0 &&
    expectedDurationSec < 60
  );
}

/**
 * Deduplicates, removes dead legacy URLs, orders concrete full-length streams
 * strictly ahead of 30-second preview clips, and omits the indirect
 * `/api/spotify/stream?...` redirect wrapper whenever concrete streams exist.
 */
export function orderAndFilterStreamCandidates(
  rawUrls: ReadonlyArray<unknown>
): string[] {
  const fullLength: string[] = [];
  const previews: string[] = [];
  const indirect: string[] = [];
  const seen = new Set<string>();

  for (const item of rawUrls) {
    if (!isPlayableStreamCandidateUrl(item)) continue;
    const trimmed = item.trim();
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);

    if (isIndirectStreamResolverUrl(trimmed)) {
      indirect.push(trimmed);
    } else if (isKnownPreviewStreamUrl(trimmed)) {
      previews.push(trimmed);
    } else {
      fullLength.push(trimmed);
    }
  }

  if (fullLength.length > 0 || previews.length > 0) {
    return [...fullLength, ...previews];
  }
  return indirect;
}

/**
 * Computes how long a resolved candidate list may stay in the client memory
 * cache before expiring so signed URLs do not go stale and preview-only hits
 * are quickly re-checked for full-length upgrades.
 */
export function computeClientCandidateCacheTtlMs(urls: readonly string[]): number {
  if (!urls || urls.length === 0) return 0;
  if (!hasFullLengthStreamCandidate(urls)) {
    return CLIENT_CACHE_TTL_MS.previewOnly;
  }
  const hasTimeLimitedUrl = urls.some((u) => {
    const lower = u.toLowerCase();
    return (
      lower.startsWith('/api/spotify/stream/gd') ||
      lower.includes('token=') ||
      lower.includes('sig=') ||
      lower.includes('sign=') ||
      lower.includes('expires=')
    );
  });
  return hasTimeLimitedUrl
    ? CLIENT_CACHE_TTL_MS.signedFullLength
    : CLIENT_CACHE_TTL_MS.stableFullLength;
}

/**
 * Determines whether a cached client candidate entry can be used directly or
 * should trigger a fresh `/api/spotify/stream/url` lookup.
 */
export function isCachedCandidateEntryUsable(
  entry: CachedStreamCandidateEntry | undefined,
  expectedDurationSec: number | undefined,
  requireFullLength: boolean,
  now = Date.now()
): boolean {
  if (!entry || entry.urls.length === 0) return false;
  if (!Number.isFinite(entry.expiresAt) || now >= entry.expiresAt) return false;

  if (requireFullLength) {
    const expectsFullTrack =
      typeof expectedDurationSec !== 'number' ||
      !Number.isFinite(expectedDurationSec) ||
      expectedDurationSec <= 0 ||
      expectedDurationSec >= 60;
    if (expectsFullTrack && !entry.hasFullLength) {
      return false;
    }
  }

  return true;
}

/**
 * Guards catalog track duration metadata updates so a 30-second preview clip
 * or a truncated full stream never overwrites a full song's catalog duration.
 */
export function shouldSyncTrackCatalogDuration(
  actualDurationSec: number,
  catalogDurationSec: number,
  activeUrl: string | null | undefined
): boolean {
  if (!Number.isFinite(actualDurationSec) || actualDurationSec <= 1) return false;

  if (
    isKnownPreviewStreamUrl(activeUrl) &&
    Number.isFinite(catalogDurationSec) &&
    catalogDurationSec >= 60
  ) {
    return false;
  }

  if (isTruncatedFullStreamMetadata(actualDurationSec, catalogDurationSec, activeUrl)) {
    return false;
  }

  return true;
}
