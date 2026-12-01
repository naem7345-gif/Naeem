import { Track, Artist, Album, Playlist, LyricLine, PodcastCatalog } from '../types/spotify';
import {
  buildSearchWarmBatches,
  shouldWarmAudioByteRange,
  type SearchWarmBatchOptions,
} from '../utils/searchWarmHelpers';
import { buildWarmPrefetchUrl } from '../utils/streamTruncationHelpers';
import {
  type CachedStreamCandidateEntry,
  canShortCircuitDirectStreamUrl,
  computeClientCandidateCacheTtlMs,
  hasFullLengthStreamCandidate,
  isCachedCandidateEntryUsable,
  isDeadLegacyStreamUrl,
  orderAndFilterStreamCandidates,
} from '../utils/streamCandidatePolicy';

export const API_BASE_URL = 'https://headphonix2.vercel.app/api/v1';

export const DEFAULT_COVER_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='300' height='300' viewBox='0 0 300 300'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%23282828'/%3E%3Cstop offset='100%25' stop-color='%23121212'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='300' height='300' fill='url(%23g)'/%3E%3Ccircle cx='150' cy='150' r='54' fill='none' stroke='%23535353' stroke-width='8'/%3E%3Ccircle cx='150' cy='150' r='16' fill='%23535353'/%3E%3C/svg%3E";

export interface ApiThumbnailObj {
  url?: string;
  endpoint?: string;
  sizes?: {
    small?: string;
    medium?: string;
    high?: string;
  };
}

export function buildTrackThumbnailUrl(trackId: string): string {
  return `${API_BASE_URL}/track/${encodeURIComponent(trackId)}/thumbnail`;
}

export function buildTrackStreamUrl(trackId: string): string {
  return `${API_BASE_URL}/track/${encodeURIComponent(trackId)}/stream`;
}

export function extractThumbnailUrl(
  thumbnail: string | ApiThumbnailObj | undefined | null,
  fallbackTrackId?: string
): string {
  if (typeof thumbnail === 'string' && thumbnail.trim()) {
    return thumbnail;
  }
  if (thumbnail && typeof thumbnail === 'object') {
    if (thumbnail.endpoint) return thumbnail.endpoint;
    if (thumbnail.url) return thumbnail.url;
    if (thumbnail.sizes?.high) return thumbnail.sizes.high;
    if (thumbnail.sizes?.medium) return thumbnail.sizes.medium;
    if (thumbnail.sizes?.small) return thumbnail.sizes.small;
  }
  if (fallbackTrackId) {
    return buildTrackThumbnailUrl(fallbackTrackId);
  }
  return DEFAULT_COVER_SVG;
}

export function extractDirectThumbnailUrl(
  thumbnail: string | ApiThumbnailObj | undefined | null
): string | undefined {
  if (typeof thumbnail === 'string' && thumbnail.trim()) {
    return thumbnail;
  }
  if (thumbnail && typeof thumbnail === 'object') {
    return thumbnail.url || thumbnail.sizes?.high || thumbnail.sizes?.medium || thumbnail.sizes?.small;
  }
  return undefined;
}

export function normalizeLyrics(rawLyrics: unknown): {
  syncedLyrics?: LyricLine[];
  lyrics?: string[];
} {
  if (!Array.isArray(rawLyrics) || rawLyrics.length === 0) {
    return {};
  }
  if (typeof rawLyrics[0] === 'string') {
    return { lyrics: rawLyrics as string[] };
  }
  const synced: LyricLine[] = rawLyrics
    .filter(
      (item): item is { timeSec: number; text: string } =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as { text?: unknown }).text === 'string' &&
        typeof (item as { timeSec?: unknown }).timeSec === 'number'
    )
    .map((item) => ({
      timeSec: item.timeSec,
      text: item.text,
    }));

  if (synced.length === 0) return {};
  return {
    syncedLyrics: synced,
    lyrics: synced.map((l) => l.text),
  };
}

export function findActiveLyricIndex(
  track: Pick<Track, 'duration' | 'lyrics' | 'syncedLyrics'> | null,
  currentTime: number
): number {
  if (!track) return -1;
  if (track.syncedLyrics && track.syncedLyrics.length > 0) {
    let activeIdx = 0;
    for (let i = 0; i < track.syncedLyrics.length; i++) {
      if (currentTime >= track.syncedLyrics[i].timeSec) {
        activeIdx = i;
      } else {
        break;
      }
    }
    return activeIdx;
  }
  if (track.lyrics && track.lyrics.length > 0) {
    const lineDuration = (track.duration || 180) / track.lyrics.length;
    return Math.min(
      Math.floor(currentTime / Math.max(lineDuration, 1)),
      track.lyrics.length - 1
    );
  }
  return -1;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeTrack(raw: any): Track {
  const id = String(raw?.id || '');
  const endpointThumb = raw?.endpoints?.thumbnail || raw?.thumbnail?.endpoint || (id ? buildTrackThumbnailUrl(id) : DEFAULT_COVER_SVG);
  const directThumb = extractDirectThumbnailUrl(raw?.thumbnail);
  const endpointStream = raw?.endpoints?.stream || (id ? buildTrackStreamUrl(id) : undefined);
  const { syncedLyrics, lyrics } = normalizeLyrics(raw?.lyrics);

  return {
    id,
    title: String(raw?.title || 'Unknown Track'),
    artist: String(raw?.artist || 'Unknown Artist'),
    artistId: raw?.artistId ? String(raw.artistId) : undefined,
    album: String(raw?.album || raw?.title || 'Single'),
    albumId: raw?.albumId ? String(raw.albumId) : undefined,
    coverUrl: endpointThumb,
    fallbackCoverUrl: directThumb || DEFAULT_COVER_SVG,
    streamUrl: endpointStream,
    fallbackStreamUrl: typeof raw?.streamUrl === 'string' ? raw.streamUrl : undefined,
    quality: typeof raw?.quality === 'string' ? raw.quality : undefined,
    duration: typeof raw?.duration === 'number' && raw.duration > 0 ? raw.duration : 180,
    releaseYear: typeof raw?.releaseYear === 'number' ? raw.releaseYear : undefined,
    syncedLyrics,
    lyrics,
    dnaSummary: typeof raw?.dna?.summary === 'string' ? raw.dna.summary : undefined,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeArtist(raw: any): Artist {
  const id = String(raw?.id || '');
  const avatarUrl = extractThumbnailUrl(raw?.thumbnail);
  const fallbackAvatarUrl = extractDirectThumbnailUrl(raw?.thumbnail) || DEFAULT_COVER_SVG;
  const rawTracks = Array.isArray(raw?.topTracks) ? raw.topTracks : Array.isArray(raw?.tracks) ? raw.tracks : [];
  const rawAlbums = Array.isArray(raw?.albums) ? raw.albums : [];

  return {
    id,
    name: String(raw?.name || 'Unknown Artist'),
    avatarUrl,
    fallbackAvatarUrl,
    monthlyListeners: String(raw?.monthlyListeners || raw?.followersFormatted || '1M+ monthly listeners'),
    followersCount: typeof raw?.followers === 'number' ? raw.followers : undefined,
    bio: String(raw?.bio || raw?.subtitle || 'Verified recording artist on Headphonix.'),
    verified: Boolean(raw?.verified ?? true),
    topTracks: rawTracks.map(normalizeTrack),
    albums: rawAlbums.map((alb: unknown) =>
      typeof alb === 'string' ? alb : normalizeAlbum(alb)
    ),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeAlbum(raw: any): Album {
  const id = String(raw?.id || '');
  const rawTracks = Array.isArray(raw?.tracks) ? raw.tracks : [];
  const coverUrl = extractThumbnailUrl(raw?.thumbnail);
  const fallbackCoverUrl = extractDirectThumbnailUrl(raw?.thumbnail) || DEFAULT_COVER_SVG;

  return {
    id,
    title: String(raw?.title || 'Unknown Album'),
    artist: String(raw?.artist || 'Various Artists'),
    coverUrl,
    fallbackCoverUrl,
    year: typeof raw?.releaseYear === 'number' ? raw.releaseYear : 2024,
    tracks: rawTracks.map(normalizeTrack),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizePlaylist(raw: any): Playlist {
  const id = String(raw?.id || '');
  const rawTracks = Array.isArray(raw?.tracks) ? raw.tracks : [];
  const coverUrl = extractThumbnailUrl(raw?.thumbnail);
  const fallbackCoverUrl = extractDirectThumbnailUrl(raw?.thumbnail) || DEFAULT_COVER_SVG;

  return {
    id,
    title: String(raw?.title || 'Featured Playlist'),
    description: String(raw?.description || raw?.subtitle || 'Curated music collection'),
    coverUrl,
    fallbackCoverUrl,
    owner: String(raw?.curator || 'Spotify'),
    followers: raw?.trackCount ? `${raw.trackCount} tracks` : undefined,
    tracks: rawTracks.map(normalizeTrack),
    gradient: 'from-[#1e4a38] to-[#121212]',
  };
}

export interface SpotifyOembedMetadata {
  title: string;
  thumbnailUrl: string;
  thumbnailWidth: number;
  thumbnailHeight: number;
  providerName: string;
  canonicalUrl: string;
  oembedApiUrl: string;
  embedUrl: string;
  type: 'track' | 'album' | 'playlist' | 'artist' | 'episode' | 'show';
  id: string;
}

export interface SpotifyOembedResolution {
  oembed: SpotifyOembedMetadata;
  track?: Track | null;
  album?: Album | null;
  playlist?: Playlist | null;
  artist?: Artist | null;
  relatedTracks: Track[];
  streamCandidates?: string[];
  streamUrl?: string | null;
  resolvedMs?: number;
}

export interface SearchResponse {
  tracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
  episodes?: Track[];
  shows?: Artist[];
  oembed?: SpotifyOembedMetadata | null;
}

export interface HomeCatalog {
  tracks: Track[];
  freshTracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
}

export const SPOTIFY_API_BASE = '/api/spotify';

const searchCache = new Map<string, SearchResponse>();
const searchInFlightMap = new Map<string, Promise<SearchResponse>>();
const oembedResolutionCache = new Map<string, SpotifyOembedResolution>();
const trackDetailCache = new Map<string, Track>();
const relatedCache = new Map<string, Track[]>();
const artistCache = new Map<string, Artist>();
const albumCache = new Map<string, Album>();
const playlistCache = new Map<string, Playlist>();
const resolvedStreamCache = new Map<string, string>();
const resolvedStreamCandidatesCache = new Map<string, CachedStreamCandidateEntry>();
const resolvedStreamFlight = new Map<string, Promise<string[]>>();
const warmedTrackIds = new Set<string>();
let homeCatalogCache: HomeCatalog | null = null;
let podcastCatalogCache: PodcastCatalog | null = null;

async function fetchJson<T>(url: string, signal?: AbortSignal, retries = 1): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { signal });
      if (res.ok) {
        return res.json() as Promise<T>;
      }
      if (res.status < 500 && res.status !== 429) {
        throw new Error(`API error ${res.status} for ${url}`);
      }
      lastError = new Error(`API error ${res.status} for ${url}`);
    } catch (err) {
      if (signal?.aborted) throw err;
      lastError = err;
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(`Failed to fetch ${url}`);
}

function isEpisodeTrack(track: Pick<Track, 'quality' | 'streamUrl'>): boolean {
  return (
    track.quality === 'Spotify Podcast' ||
    Boolean(track.streamUrl && track.streamUrl.includes('type=episode'))
  );
}

export interface GetCachedStreamOptions {
  expectedDurationSec?: number;
  allowPreviewOnly?: boolean;
}

function setCachedStreamCandidates(
  trackId: string,
  rawUrls: ReadonlyArray<unknown>,
  options?: { preserveFullLength?: boolean }
): string[] {
  const ordered = orderAndFilterStreamCandidates(rawUrls);
  if (!trackId || ordered.length === 0) return [];

  const hasFullLength = hasFullLengthStreamCandidate(ordered);
  if (options?.preserveFullLength && !hasFullLength) {
    const existing = resolvedStreamCandidatesCache.get(trackId);
    if (existing && existing.hasFullLength && Date.now() < existing.expiresAt) {
      return existing.urls;
    }
  }

  const ttlMs = computeClientCandidateCacheTtlMs(ordered);
  resolvedStreamCandidatesCache.set(trackId, {
    urls: ordered,
    expiresAt: Date.now() + ttlMs,
    hasFullLength,
  });
  resolvedStreamCache.set(trackId, ordered[0]);
  return ordered;
}

export function getCachedTrackStreamUrl(trackId: string): string | null {
  const list = getCachedTrackStreamCandidates(trackId);
  return list[0] || null;
}

export function getCachedTrackStreamCandidates(
  trackId: string,
  options?: GetCachedStreamOptions
): string[] {
  if (!trackId) return [];
  const entry = resolvedStreamCandidatesCache.get(trackId);
  if (!entry) return [];

  const now = Date.now();
  if (now >= entry.expiresAt) {
    resolvedStreamCandidatesCache.delete(trackId);
    resolvedStreamCache.delete(trackId);
    return [];
  }

  const requireFullLength = options?.allowPreviewOnly === false;
  if (!isCachedCandidateEntryUsable(entry, options?.expectedDurationSec, requireFullLength, now)) {
    return [];
  }
  return entry.urls;
}

export function hasOnlyPreviewCachedCandidates(trackId: string): boolean {
  if (!trackId) return false;
  const entry = resolvedStreamCandidatesCache.get(trackId);
  if (!entry || Date.now() >= entry.expiresAt) return false;
  return entry.urls.length > 0 && !entry.hasFullLength;
}

export function invalidateCachedTrackStream(trackId: string): void {
  if (!trackId) return;
  resolvedStreamCache.delete(trackId);
  resolvedStreamCandidatesCache.delete(trackId);
  warmedTrackIds.delete(trackId);
}

export async function resolveTrackStreamCandidates(
  track: Pick<
    Track,
    'id' | 'title' | 'artist' | 'streamUrl' | 'fallbackStreamUrl' | 'quality' | 'duration'
  >,
  options?: { forceRefresh?: boolean }
): Promise<string[]> {
  if (!track?.id) return [];
  const forceRefresh = Boolean(options?.forceRefresh);
  const existingBeforeRefresh = resolvedStreamCandidatesCache.get(track.id);
  const upgradingPreviewCache = Boolean(
    existingBeforeRefresh &&
      Date.now() < existingBeforeRefresh.expiresAt &&
      !existingBeforeRefresh.hasFullLength
  );

  if (forceRefresh) {
    invalidateCachedTrackStream(track.id);
  } else if (isCachedCandidateEntryUsable(existingBeforeRefresh, track.duration, true)) {
    return existingBeforeRefresh!.urls;
  }

  if (!forceRefresh && canShortCircuitDirectStreamUrl(track.streamUrl, track.duration)) {
    const directList = setCachedStreamCandidates(track.id, [
      track.streamUrl,
      track.fallbackStreamUrl,
    ]);
    if (directList.length > 0) {
      return directList;
    }
  }

  const shouldBypassServerCache = forceRefresh || upgradingPreviewCache;
  const inFlight = !shouldBypassServerCache ? resolvedStreamFlight.get(track.id) : undefined;
  if (inFlight) return inFlight;

  const qs = new URLSearchParams({
    id: track.id,
    title: track.title || '',
    artist: track.artist || '',
  });
  if (typeof track.duration === 'number' && Number.isFinite(track.duration) && track.duration > 0) {
    qs.set('duration', String(Math.round(track.duration)));
  }
  if (isEpisodeTrack(track)) {
    qs.set('type', 'episode');
  }
  if (
    track.fallbackStreamUrl &&
    /^https?:\/\//i.test(track.fallbackStreamUrl) &&
    !isDeadLegacyStreamUrl(track.fallbackStreamUrl)
  ) {
    qs.set('preview', track.fallbackStreamUrl);
  }
  if (shouldBypassServerCache) {
    qs.set('nocache', '1');
  }

  const promise = (async (): Promise<string[]> => {
    try {
      const res = await fetch(`${SPOTIFY_API_BASE}/stream/url?${qs.toString()}`);
      if (res.ok) {
        const json = (await res.json()) as {
          streamUrl?: string | null;
          fallbackStreamUrl?: string | null;
          candidates?: string[];
        };
        const rawList = [
          json?.streamUrl,
          json?.fallbackStreamUrl,
          ...(Array.isArray(json?.candidates) ? json.candidates : []),
          track.fallbackStreamUrl,
        ];
        const ordered = setCachedStreamCandidates(track.id, rawList, {
          preserveFullLength: !forceRefresh,
        });
        if (ordered.length > 0) {
          return ordered;
        }
      }
    } catch {
      // fall through without poisoning cache with a transient preview fallback
    }
    return orderAndFilterStreamCandidates([track.fallbackStreamUrl]);
  })();

  resolvedStreamFlight.set(track.id, promise);
  try {
    return await promise;
  } finally {
    if (resolvedStreamFlight.get(track.id) === promise) {
      resolvedStreamFlight.delete(track.id);
    }
  }
}

export async function resolveTrackStreamUrl(
  track: Pick<
    Track,
    'id' | 'title' | 'artist' | 'streamUrl' | 'fallbackStreamUrl' | 'quality' | 'duration'
  >
): Promise<string | null> {
  const candidates = await resolveTrackStreamCandidates(track);
  return candidates[0] || null;
}

const warmedByteRangeUrls = new Set<string>();
let intentPreloadAudio: HTMLAudioElement | null = null;
let intentPreloadTimer: number | null = null;
let intentPreloadUrl: string | null = null;

export function clearIntentAudioPreload(): void {
  if (intentPreloadTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(intentPreloadTimer);
    intentPreloadTimer = null;
  }
  if (intentPreloadAudio) {
    intentPreloadAudio.pause();
    intentPreloadAudio.removeAttribute('src');
    intentPreloadAudio.load();
    intentPreloadUrl = null;
  }
}

function executeIntentAudioWarm(url: string): void {
  if (!url || intentPreloadUrl === url) return;
  if (shouldWarmAudioByteRange(url)) {
    if (!warmedByteRangeUrls.has(url)) {
      warmedByteRangeUrls.add(url);
      const warmTarget = buildWarmPrefetchUrl(url);
      void fetch(warmTarget.url, {
        cache: 'no-store',
        ...(warmTarget.useRangeHeader ? { headers: { Range: 'bytes=0-65535' } } : {}),
      }).catch(() => {
        warmedByteRangeUrls.delete(url);
      });
    }
    return;
  }

  if (!intentPreloadAudio) {
    intentPreloadAudio = new Audio();
    intentPreloadAudio.muted = true;
    intentPreloadAudio.preload = 'auto';
    intentPreloadAudio.crossOrigin = 'anonymous';
  }
  intentPreloadUrl = url;
  intentPreloadAudio.src = url;
  intentPreloadAudio.load();
}

function scheduleIntentAudioWarm(url: string, immediate = false): void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
  if (!url || intentPreloadUrl === url) return;

  if (intentPreloadTimer !== null) {
    window.clearTimeout(intentPreloadTimer);
    intentPreloadTimer = null;
  }

  if (immediate) {
    executeIntentAudioWarm(url);
    return;
  }

  intentPreloadTimer = window.setTimeout(() => {
    intentPreloadTimer = null;
    executeIntentAudioWarm(url);
  }, 25);
}

function hydrateResolvedCandidates(
  trackId: string,
  candidates: unknown,
  fallbackStreamUrl?: string
): void {
  if (!trackId || !Array.isArray(candidates)) return;
  setCachedStreamCandidates(trackId, [...candidates, fallbackStreamUrl], {
    preserveFullLength: true,
  });
}

export function warmTrackStreams(
  tracks: Track[],
  options: SearchWarmBatchOptions = {}
): void {
  const now = Date.now();
  const skipIds = new Set<string>(warmedTrackIds);
  for (const [id, entry] of resolvedStreamCandidatesCache.entries()) {
    if (isCachedCandidateEntryUsable(entry, undefined, true, now)) {
      skipIds.add(id);
    }
  }
  const batches = buildSearchWarmBatches(tracks, skipIds, {
    maxTotal: options.maxTotal ?? 20,
    batchSize: options.batchSize ?? 6,
  });
  if (batches.length === 0) return;

  for (const batch of batches) {
    for (const t of batch) {
      warmedTrackIds.add(t.id);
    }
  }

  void (async () => {
    for (const batch of batches) {
      try {
        const res = await fetch(`${SPOTIFY_API_BASE}/stream/warm`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            tracks: batch.map((t) => ({
              id: t.id,
              title: t.title,
              artist: t.artist,
              duration: t.duration,
              fallbackStreamUrl: t.fallbackStreamUrl,
              type: isEpisodeTrack(t) ? 'episode' : 'track',
            })),
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as { streams?: Record<string, string[]> };
          const streamMap = json?.streams;
          if (streamMap && typeof streamMap === 'object') {
            for (const t of batch) {
              const resolved = streamMap[t.id];
              if (Array.isArray(resolved) && resolved.length > 0) {
                hydrateResolvedCandidates(t.id, resolved, t.fallbackStreamUrl);
              } else if (!getCachedTrackStreamCandidates(t.id, { expectedDurationSec: t.duration, allowPreviewOnly: false }).length) {
                warmedTrackIds.delete(t.id);
              }
            }
          }
        } else {
          for (const t of batch) {
            if (!getCachedTrackStreamCandidates(t.id, { expectedDurationSec: t.duration, allowPreviewOnly: false }).length) {
              warmedTrackIds.delete(t.id);
            }
          }
        }
      } catch {
        for (const t of batch) {
          if (!getCachedTrackStreamCandidates(t.id, { expectedDurationSec: t.duration, allowPreviewOnly: false }).length) {
            warmedTrackIds.delete(t.id);
          }
        }
      }
    }
  })();
}

export function prefetchTrackOnIntent(
  track: Pick<
    Track,
    'id' | 'title' | 'artist' | 'streamUrl' | 'fallbackStreamUrl' | 'quality' | 'duration'
  >,
  immediate = false
): void {
  if (!track?.id) return;
  const cached = getCachedTrackStreamCandidates(track.id, {
    expectedDurationSec: track.duration,
    allowPreviewOnly: false,
  });
  if (cached.length > 0) {
    scheduleIntentAudioWarm(cached[0], immediate);
    return;
  }

  void resolveTrackStreamCandidates(track).then((candidates) => {
    if (candidates.length > 0) {
      scheduleIntentAudioWarm(candidates[0], immediate);
    }
  });
}

export async function searchMusic(
  query: string,
  signal?: AbortSignal
): Promise<SearchResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { tracks: [], artists: [], albums: [], playlists: [] };
  }

  const cacheKey = trimmed.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  if (!signal) {
    const existing = searchInFlightMap.get(cacheKey);
    if (existing) return existing;
  }

  const promise = (async () => {
    const json = await fetchJson<Partial<SearchResponse>>(
      `${SPOTIFY_API_BASE}/search?q=${encodeURIComponent(trimmed)}&limit=24`,
      signal
    );

    const result: SearchResponse = {
      tracks: dedupeById(Array.isArray(json?.tracks) ? json.tracks : []),
      artists: dedupeById(Array.isArray(json?.artists) ? json.artists : []),
      albums: dedupeById(Array.isArray(json?.albums) ? json.albums : []),
      playlists: dedupeById(Array.isArray(json?.playlists) ? json.playlists : []),
      episodes: dedupeById(Array.isArray(json?.episodes) ? json.episodes : []),
      shows: dedupeById(Array.isArray(json?.shows) ? json.shows : []),
      oembed: json?.oembed || null,
    };

    searchCache.set(cacheKey, result);
    return result;
  })();

  if (!signal) {
    searchInFlightMap.set(cacheKey, promise);
  }
  try {
    return await promise;
  } finally {
    if (!signal) {
      searchInFlightMap.delete(cacheKey);
    }
  }
}

export async function resolveSpotifyOembedUrl(
  rawUrl: string,
  signal?: AbortSignal
): Promise<SpotifyOembedResolution | null> {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const cacheKey = trimmed.toLowerCase();
  const cached = oembedResolutionCache.get(cacheKey);
  if (cached) {
    if (cached.track && cached.streamCandidates?.length) {
      hydrateResolvedCandidates(cached.track.id, cached.streamCandidates, cached.track.fallbackStreamUrl);
    }
    return cached;
  }

  const json = await fetchJson<Partial<SpotifyOembedResolution> & { candidates?: string[] }>(
    `${SPOTIFY_API_BASE}/oembed?url=${encodeURIComponent(trimmed)}`,
    signal,
    0
  );
  if (!json?.oembed) return null;

  const streamCandidates = Array.isArray(json.streamCandidates)
    ? json.streamCandidates
    : Array.isArray(json.candidates)
      ? json.candidates
      : [];

  const resolved: SpotifyOembedResolution = {
    oembed: json.oembed,
    track: json.track || null,
    album: json.album || null,
    playlist: json.playlist || null,
    artist: json.artist || null,
    relatedTracks: dedupeById(Array.isArray(json.relatedTracks) ? json.relatedTracks : []),
    streamCandidates,
    streamUrl: streamCandidates[0] || json.streamUrl || null,
  };

  if (resolved.track && streamCandidates.length > 0) {
    hydrateResolvedCandidates(resolved.track.id, streamCandidates, resolved.track.fallbackStreamUrl);
  }

  oembedResolutionCache.set(cacheKey, resolved);
  return resolved;
}

export async function resolveSpotifyFastPlay(
  urlOrId: string,
  signal?: AbortSignal
): Promise<SpotifyOembedResolution | null> {
  const trimmed = urlOrId.trim();
  if (!trimmed) return null;

  const cacheKey = trimmed.toLowerCase();
  const cached = oembedResolutionCache.get(cacheKey);
  if (cached && (!cached.track || (cached.streamCandidates && cached.streamCandidates.length > 0))) {
    if (cached.track && cached.streamCandidates?.length) {
      hydrateResolvedCandidates(cached.track.id, cached.streamCandidates, cached.track.fallbackStreamUrl);
    }
    return cached;
  }

  const json = await fetchJson<Partial<SpotifyOembedResolution> & { candidates?: string[] }>(
    `${SPOTIFY_API_BASE}/play?url=${encodeURIComponent(trimmed)}`,
    signal,
    0
  );
  if (!json?.oembed) return null;

  const streamCandidates = Array.isArray(json.streamCandidates)
    ? json.streamCandidates
    : Array.isArray(json.candidates)
      ? json.candidates
      : [];

  const resolved: SpotifyOembedResolution = {
    oembed: json.oembed,
    track: json.track || null,
    album: json.album || null,
    playlist: json.playlist || null,
    artist: json.artist || null,
    relatedTracks: dedupeById(Array.isArray(json.relatedTracks) ? json.relatedTracks : []),
    streamCandidates,
    streamUrl: streamCandidates[0] || json.streamUrl || null,
    resolvedMs: typeof json.resolvedMs === 'number' ? json.resolvedMs : undefined,
  };

  if (resolved.track && streamCandidates.length > 0) {
    hydrateResolvedCandidates(resolved.track.id, streamCandidates, resolved.track.fallbackStreamUrl);
  }

  oembedResolutionCache.set(cacheKey, resolved);
  if (resolved.oembed.canonicalUrl) {
    oembedResolutionCache.set(resolved.oembed.canonicalUrl.toLowerCase(), resolved);
  }
  return resolved;
}

export async function getTrackDetails(trackId: string): Promise<Track | null> {
  if (!trackId) return null;
  const cached = trackDetailCache.get(trackId);
  if (cached) return cached;

  try {
    const json = await fetchJson<{ data?: Track }>(
      `${SPOTIFY_API_BASE}/track/${encodeURIComponent(trackId)}`
    );
    if (!json?.data) return null;
    trackDetailCache.set(trackId, json.data);
    return json.data;
  } catch {
    return null;
  }
}

export interface TrackLyricsResult {
  syncedLyrics: LyricLine[];
  lyrics: string[];
  instrumental: boolean;
  source: 'lrclib' | 'lyrics.ovh' | null;
}

const trackLyricsCache = new Map<string, TrackLyricsResult>();
const trackLyricsInFlight = new Map<string, Promise<TrackLyricsResult>>();

export async function getTrackLyrics(
  track: Pick<Track, 'id' | 'title' | 'artist' | 'album' | 'duration'>
): Promise<TrackLyricsResult> {
  const empty: TrackLyricsResult = {
    syncedLyrics: [],
    lyrics: [],
    instrumental: false,
    source: null,
  };
  if (!track?.title) return empty;

  const key = track.id || `${track.title}::${track.artist}`;
  const cached = trackLyricsCache.get(key);
  if (cached) return cached;

  const existing = trackLyricsInFlight.get(key);
  if (existing) return existing;

  const qs = new URLSearchParams({
    title: track.title,
    artist: track.artist || '',
  });
  if (track.album) qs.set('album', track.album);
  if (typeof track.duration === 'number' && Number.isFinite(track.duration) && track.duration > 0) {
    qs.set('duration', String(Math.round(track.duration)));
  }

  const promise = (async (): Promise<TrackLyricsResult> => {
    try {
      const json = await fetchJson<Partial<TrackLyricsResult>>(
        `${SPOTIFY_API_BASE}/lyrics?${qs.toString()}`
      );
      const synced = Array.isArray(json?.syncedLyrics)
        ? json.syncedLyrics.filter(
            (l): l is LyricLine =>
              Boolean(l && typeof l.timeSec === 'number' && typeof l.text === 'string' && l.text.trim())
          )
        : [];
      const plain = Array.isArray(json?.lyrics)
        ? json.lyrics.filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
        : synced.map((l) => l.text);

      const result: TrackLyricsResult = {
        syncedLyrics: synced,
        lyrics: plain,
        instrumental: Boolean(json?.instrumental),
        source: json?.source === 'lrclib' || json?.source === 'lyrics.ovh' ? json.source : null,
      };
      if (result.syncedLyrics.length > 0 || result.lyrics.length > 0 || result.instrumental) {
        trackLyricsCache.set(key, result);
      }
      return result;
    } catch {
      return empty;
    }
  })();

  trackLyricsInFlight.set(key, promise);
  try {
    return await promise;
  } finally {
    trackLyricsInFlight.delete(key);
  }
}

export async function getRelatedTracks(trackId: string): Promise<Track[]> {
  if (!trackId) return [];
  const cached = relatedCache.get(trackId);
  if (cached) return cached;

  try {
    const json = await fetchJson<{ data?: Track[] }>(
      `${SPOTIFY_API_BASE}/track/${encodeURIComponent(trackId)}/related`
    );
    const tracks = Array.isArray(json?.data) ? json.data : [];
    relatedCache.set(trackId, tracks);
    return tracks;
  } catch {
    return [];
  }
}

export async function getArtistDetails(artistId: string): Promise<Artist | null> {
  if (!artistId) return null;
  const cached = artistCache.get(artistId);
  if (cached) return cached;

  try {
    const json = await fetchJson<{ data?: Artist }>(
      `${SPOTIFY_API_BASE}/artist/${encodeURIComponent(artistId)}`
    );
    if (!json?.data) return null;
    artistCache.set(artistId, json.data);
    return json.data;
  } catch {
    return null;
  }
}

export async function getAlbumDetails(albumId: string): Promise<Album | null> {
  if (!albumId) return null;
  const cached = albumCache.get(albumId);
  if (cached) return cached;

  try {
    const json = await fetchJson<{ data?: Album }>(
      `${SPOTIFY_API_BASE}/album/${encodeURIComponent(albumId)}`
    );
    if (!json?.data) return null;
    albumCache.set(albumId, json.data);
    return json.data;
  } catch {
    return null;
  }
}

export async function getPlaylistDetails(
  playlistId: string,
  fallbackTitle?: string
): Promise<Playlist | null> {
  if (!playlistId) return null;
  const cached = playlistCache.get(playlistId);
  if (cached) return cached;

  try {
    const qs = fallbackTitle ? `?title=${encodeURIComponent(fallbackTitle)}` : '';
    const json = await fetchJson<{ data?: Playlist }>(
      `${SPOTIFY_API_BASE}/playlist/${encodeURIComponent(playlistId)}${qs}`
    );
    if (!json?.data) return null;
    playlistCache.set(playlistId, json.data);
    return json.data;
  } catch {
    return null;
  }
}

export function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (item.id && !seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

export function mergeUniqueTracks(primary: Track[], extra: Track[]): Track[] {
  return dedupeById([...primary, ...extra]);
}

export function interleaveArrays<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const maxLen = lists.reduce((max, list) => Math.max(max, list.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const list of lists) {
      if (i < list.length) {
        out.push(list[i]);
      }
    }
  }
  return out;
}

export function isValidArtworkUrl(url?: string): boolean {
  if (!url || url === DEFAULT_COVER_SVG) return false;
  if (url.includes('artist_avatar@')) return false;
  return true;
}

const TRIBUTE_NAME_PATTERN = /\b(piano covers|karaoke|tribute|pirate|too close|nightcore|cover band|instrumental version|ka fan|fan club)\b/i;

export const HOME_SEED_QUERIES = [
  'Arijit Singh',
  'Diljit Dosanjh',
  'Shreya Ghoshal',
  'Karan Aujla',
  'Anirudh Ravichander',
  'A.R. Rahman',
  'Pritam',
  'The Weeknd',
];

export function selectPrimaryArtist(artists: Artist[], query: string): Artist | undefined {
  if (!artists.length) return undefined;
  const normalizedQuery = query.trim().toLowerCase();

  const scored = artists
    .filter((artist) => isValidArtworkUrl(artist.avatarUrl) && !TRIBUTE_NAME_PATTERN.test(artist.name))
    .map((artist) => {
      const nameLower = artist.name.trim().toLowerCase();
      let score = 0;
      if (nameLower === normalizedQuery) score += 1000;
      else if (nameLower.includes(normalizedQuery)) score += 400;
      if (artist.avatarUrl.includes('scdn.co') || artist.avatarUrl.includes('saavncdn.com')) score += 150;
      if (artist.followersCount) {
        score += Math.min(Math.log10(Math.max(artist.followersCount, 1)) * 20, 200);
      }
      return { artist, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored[0]?.artist ?? artists.find((a) => isValidArtworkUrl(a.avatarUrl)) ?? artists[0];
}

export function selectPrimaryPlaylist(playlists: Playlist[]): Playlist | undefined {
  if (!playlists.length) return undefined;
  const scored = playlists
    .filter((pl) => isValidArtworkUrl(pl.coverUrl))
    .map((pl) => {
      let score = 0;
      if (pl.owner.toLowerCase().includes('editorial') || pl.owner.toLowerCase() === 'spotify') score += 500;
      if (pl.title.toLowerCase().startsWith('this is ')) score += 300;
      if (pl.coverUrl.includes('scdn.co') || pl.coverUrl.includes('saavncdn.com')) score += 200;
      if (pl.owner.toLowerCase().includes('radio')) score -= 250;
      return { pl, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored[0]?.pl ?? playlists[0];
}

export const VIBE_SEED_QUERIES = [
  'Bollywood Hits',
  'Punjabi Hits',
  '90s Hindi Hits',
  'Hindi Lofi',
];

export async function getHomeCatalog(): Promise<HomeCatalog> {
  if (homeCatalogCache) return homeCatalogCache;

  const json = await fetchJson<Partial<HomeCatalog>>(`${SPOTIFY_API_BASE}/home`);
  const catalog: HomeCatalog = {
    tracks: Array.isArray(json?.tracks) ? json.tracks : [],
    freshTracks: Array.isArray(json?.freshTracks) ? json.freshTracks : [],
    artists: Array.isArray(json?.artists) ? json.artists : [],
    albums: Array.isArray(json?.albums) ? json.albums : [],
    playlists: Array.isArray(json?.playlists) ? json.playlists : [],
  };

  if (catalog.tracks.length > 0 || catalog.artists.length > 0) {
    homeCatalogCache = catalog;
  }

  return catalog;
}

export const PODCAST_SEED_QUERIES = [
  'podcast',
  'fearless motivation speech',
  'andrew huberman',
  'bhagavad gita hindi',
  'horror story hindi',
  'panchatantra stories',
  'true crime garage',
  'sadhguru speech',
];

const PODCAST_KEYWORDS =
  /(पॉडकास्ट|पोडकास्ट|कहानी|कहानियां|भगवद\s*गीता|गीता|महाभारत|चाणक्य|मोटिवेशन)|\b(podcast|podcasts|episode|episodes|speech|story|stories|nsdr|geeta|gita|motivation|motivational|talk|talks|chapter|chapters|kahani|kahaniya|audiobook|true crime|huberman|sadhguru|panchatantra|meditation|ramayan|ranveer|allahbadia|beerbiceps|raj shamani|rogan|trs)\b/i;

const HINDI_STORY_SCRIPT_PATTERN = /[\u0900-\u097F]/;

const EXCLUDED_PODCAST_ARTIST_PATTERN =
  /\b(instrumentals|marconi union|american horror story cast|karaoke|tribute|cover band|chillout|relaxing spa|sleep helpers|nashville demo|chatterbox|car driving)\b/i;

const EXCLUDED_PODCAST_PLAYLIST_PATTERN =
  /\b(fall asleep|gentle acoustic|80s sing-alongs|running to metal|deep chill|feel-good classic|presenting chris)\b/i;

export function scorePodcastEpisode(track: Track): number {
  const titleLower = track.title.trim().toLowerCase();
  const haystack = `${track.title} ${track.artist} ${track.album}`;

  let score = 0;
  if (isEpisodeTrack(track)) score += 320;
  if (PODCAST_KEYWORDS.test(haystack)) score += 300;
  if (HINDI_STORY_SCRIPT_PATTERN.test(track.title)) score += 350;
  if (/\b(episode|ep\.?\s*\d+|speech|nsdr|geeta|gita|chapter)\b/i.test(track.title)) score += 250;
  if (track.duration >= 300) score += 200;
  else if (track.duration >= 180) score += 80;
  if (isValidArtworkUrl(track.coverUrl)) score += 100;

  if (!isEpisodeTrack(track) && titleLower === 'podcast' && track.duration < 240) {
    score -= 400;
  }
  if (!isEpisodeTrack(track) && /\b(remix|lofi|edm|chillout|workout music)\b/i.test(haystack)) {
    score -= 350;
  }

  return score;
}

export function isPodcastShowArtist(artist: Artist): boolean {
  if (!isValidArtworkUrl(artist.avatarUrl)) return false;
  if (EXCLUDED_PODCAST_ARTIST_PATTERN.test(artist.name)) return false;
  if (TRIBUTE_NAME_PATTERN.test(artist.name)) return false;
  return (
    artist.monthlyListeners === 'Spotify Podcast' ||
    artist.bio.includes(' — Podcast by ') ||
    PODCAST_KEYWORDS.test(artist.name) ||
    PODCAST_KEYWORDS.test(artist.bio) ||
    /\b(huberman|sadhguru|rogan|garage|rohn|peterson|shailendra|apurva|raj shamani|ranveer|allahbadia|beerbiceps)\b/i.test(artist.name)
  );
}

export function isPodcastPlaylist(playlist: Playlist): boolean {
  if (!isValidArtworkUrl(playlist.coverUrl)) return false;
  if (playlist.isPodcast) return true;
  if (playlist.id.startsWith('pl-radio-')) return false;
  if (EXCLUDED_PODCAST_PLAYLIST_PATTERN.test(playlist.title)) return false;
  return PODCAST_KEYWORDS.test(playlist.title) || PODCAST_KEYWORDS.test(playlist.description);
}

export async function getPodcastCatalog(): Promise<PodcastCatalog> {
  if (podcastCatalogCache) return podcastCatalogCache;

  const json = await fetchJson<Partial<PodcastCatalog>>(`${SPOTIFY_API_BASE}/podcasts`);
  const catalog: PodcastCatalog = {
    episodes: Array.isArray(json?.episodes) ? json.episodes : [],
    shows: Array.isArray(json?.shows) ? json.shows : [],
    playlists: Array.isArray(json?.playlists) ? json.playlists : [],
  };

  if (catalog.episodes.length > 0 || catalog.shows.length > 0 || catalog.playlists.length > 0) {
    podcastCatalogCache = catalog;
  }

  return catalog;
}
