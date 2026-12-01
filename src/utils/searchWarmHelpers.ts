import type { Track } from '../types/spotify.ts';

export interface RankedStreamCandidateLike {
  url: string;
  score: number;
  isFullLength: boolean;
  artistVerified?: boolean;
}

export interface SearchWarmBatchOptions {
  maxTotal?: number;
  batchSize?: number;
}

/**
 * Splits uncached search tracks into ordered warming batches so the first
 * visible songs hydrate immediately while rows #4+ follow right behind
 * without saturating browser or upstream provider sockets.
 */
export function buildSearchWarmBatches<T extends { id: string }>(
  tracks: readonly T[],
  skipIds: ReadonlySet<string>,
  options: SearchWarmBatchOptions = {}
): T[][] {
  const maxTotal = Math.max(1, Math.floor(options.maxTotal ?? 20));
  const batchSize = Math.max(1, Math.floor(options.batchSize ?? 6));

  const seen = new Set<string>();
  const eligible: T[] = [];

  for (const track of tracks) {
    if (!track?.id) continue;
    if (seen.has(track.id) || skipIds.has(track.id)) continue;
    seen.add(track.id);
    eligible.push(track);
    if (eligible.length >= maxTotal) break;
  }

  const batches: T[][] = [];
  for (let i = 0; i < eligible.length; i += batchSize) {
    batches.push(eligible.slice(i, i + batchSize));
  }
  return batches;
}

/**
 * Returns the prioritized, deduplicated list of search tracks to pre-warm for
 * the active search tab so songs #4 and below are resolved before the user clicks.
 */
export function collectVisibleSearchTracks(
  tracks: readonly Track[],
  podcastTracks: readonly Track[],
  activeTab: string
): Track[] {
  const ordered: Track[] = [];
  const seen = new Set<string>();

  const pushUnique = (list: readonly Track[], limit: number) => {
    let added = 0;
    for (const item of list) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      ordered.push(item);
      added += 1;
      if (added >= limit) break;
    }
  };

  if (activeTab === 'podcasts') {
    pushUnique(podcastTracks, 12);
    pushUnique(tracks, 6);
  } else if (activeTab === 'songs') {
    pushUnique(tracks, 24);
  } else {
    // 'all' tab displays Top Result + 5 Top Songs + 10 Songs rows + optional Podcasts
    pushUnique(tracks, 16);
    pushUnique(podcastTracks, 4);
  }

  return ordered;
}

/**
 * Returns true when the URL routes through our local audio buffer/proxy endpoints
 * where an early byte-range fetch warms the server-side stream buffer before click.
 */
export function shouldWarmAudioByteRange(streamUrl: string | null | undefined): boolean {
  if (!streamUrl || typeof streamUrl !== 'string') return false;
  const trimmed = streamUrl.trim();
  return (
    trimmed.startsWith('/api/spotify/stream/sc') ||
    trimmed.startsWith('/api/spotify/stream/gd') ||
    trimmed.startsWith('/api/spotify/stream/proxy')
  );
}

/**
 * Determines whether fast primary providers (Saavn / SoundCloud) have already
 * found a high-confidence full-length track so the server can return immediately
 * instead of blocking on slower fallback providers (Audius / iTunes / Embed).
 */
export function shouldFastReturnStreamCandidates(
  candidates: readonly RankedStreamCandidateLike[],
  minFastScore = 340
): boolean {
  return candidates.some(
    (c) =>
      Boolean(c.url) &&
      c.isFullLength &&
      c.artistVerified !== false &&
      c.score >= minFastScore
  );
}

/**
 * Picks the upcoming tracks after the current index in a playback queue so
 * next-song transitions and adjacent row clicks stay warmed in cache.
 */
export function selectUpcomingQueueTracks<T extends { id: string }>(
  queue: readonly T[],
  currentIndex: number,
  lookahead = 4
): T[] {
  if (queue.length === 0 || lookahead <= 0) return [];
  const start = Math.max(0, currentIndex + 1);
  const picked: T[] = [];
  const seen = new Set<string>();
  const currentId = queue[currentIndex]?.id;
  if (currentId) seen.add(currentId);

  for (let i = start; i < queue.length && picked.length < lookahead; i++) {
    const item = queue[i];
    if (item?.id && !seen.has(item.id)) {
      seen.add(item.id);
      picked.push(item);
    }
  }
  return picked;
}
