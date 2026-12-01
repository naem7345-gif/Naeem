import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import type {
  Track,
  Artist,
  Album,
  Playlist,
  PodcastCatalog,
  LyricLine,
} from './src/types/spotify.ts';
import {
  extractSpotifyId,
  decodeHtmlEntities,
  normalizeSpotifyPathfinderTrack,
  normalizeSpotifyPathfinderArtist,
  normalizeSpotifyPathfinderAlbum,
  normalizeSpotifyPathfinderPlaylist,
  normalizeSpotifyPodcastShow,
  normalizeSpotifyEpisodeTrack,
  normalizeSpotifyEmbedEntity,
  SPOTIFY_FALLBACK_COVER_SVG,
} from './src/services/spotifyNormalizer.ts';
import {
  FALLBACK_TOTP_SECRETS,
  type TotpSecretEntry,
  deriveTotpKey,
  generateTotp,
} from './src/services/spotifyTotp.ts';
import {
  cleanSearchTitle,
  evaluateAudioCandidateMatch,
  normalizeComparableText,
  isValidAudioBuffer,
  dedupePlayableUrls,
  isNonAudioMediaUrl,
  isPreviewStreamUrl,
  scoreStreamDurationMatch,
} from './src/utils/streamHelpers.ts';
import {
  expandLocalizedSearchQueries,
  isPhonkAliasQuery,
  isPodcastSearchQuery,
  stripCollectionKeywords,
} from './src/utils/searchHelpers.ts';
import { shouldFastReturnStreamCandidates } from './src/utils/searchWarmHelpers.ts';
import {
  shouldStreamHlsIncrementally,
  isSoundCloudPreviewTranscodingUrl,
  sumHlsPlaylistDurationSec,
  getBoundedRangeEndFromZero,
  sliceSegmentForByteLimit,
} from './src/utils/streamRangeHelpers.ts';
import {
  cleanLyricLookupQuery,
  parsePlainLyrics,
  parseSyncedLrc,
  selectBestLrclibMatch,
  type LrclibRecord,
} from './src/utils/lyricsHelpers.ts';
import {
  parseSpotifyLink,
  isSafeSpotifyThumbnailUrl,
  type ParsedSpotifyLink,
  type SpotifyEntityType,
} from './src/utils/spotifyLinkUtils.ts';
import {
  selectDiverseStreamCandidates,
  computeStreamBundleCacheTtlMs,
  shouldFastReturnWithSpotifyPreview,
  extractSpotifyPreviewUrlFromHtml,
  isOfficialSpotifyAudioUrl,
} from './src/utils/streamFastStartHelpers.ts';
import {
  isAllowedGdSource,
  isTruncatedGdStreamSize,
  isSafeGdUpstreamAudioUrl,
  buildGdStreamProxyPath,
  type GdStudioSource,
} from './src/utils/gdStudioHelpers.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const PATHFINDER_HASHES: Record<string, string> = {
  home: '5fb7da7a03ee2776c0670856609cb85a189a3cecc36cc160b91cde79063b9cf1',
  searchDesktop: 'eef7cc54888d91bdd6802623477873caa3948ae173a0c34fd86827b267e94c03',
  queryArtistOverview: 'eafb1620d783ece118e72fbfede2b0064483e029d3c1aafafa1c2de0e25a89e7',
  getAlbum: '0b6ce3511e1b02e4a40fa95440f992acbe85080eb308af9194322d708fc1914f',
  fetchPlaylist: '21ea11a6ac75a5f3e01fd365d29c18e0a4a8b7dc09f89bbb5d73910190c6acaf',
  getTrack: 'e7b1bf4e95cb3d733d48b442f93006e9712fd504e8b88d7a82e6e3bac9306a6b',
};

interface CachedSession {
  accessToken: string;
  clientToken: string;
  clientId: string;
  expiresAt: number;
}

let sessionCache: CachedSession | null = null;
let sessionPromise: Promise<CachedSession> | null = null;
let activeTotpSecrets: TotpSecretEntry[] = [...FALLBACK_TOTP_SECRETS];

const homeCache: { data: unknown | null; expiresAt: number } = {
  data: null,
  expiresAt: 0,
};
const podcastCache: { data: PodcastCatalog | null; expiresAt: number } = {
  data: null,
  expiresAt: 0,
};
interface SpotifySearchResultBundle {
  tracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
  episodes: Track[];
  shows: Artist[];
}

interface ResolvedStreamBundle {
  streamUrl: string | null;
  fallbackStreamUrl?: string | null;
  candidates: string[];
  lyrics?: unknown;
}

const searchResultCache = new Map<string, { data: SpotifySearchResultBundle; expiresAt: number }>();
const searchInFlight = new Map<string, Promise<SpotifySearchResultBundle>>();
const streamResolveCache = new Map<string, { bundle: ResolvedStreamBundle; expiresAt: number }>();
const streamResolveInFlight = new Map<string, Promise<ResolvedStreamBundle>>();

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function refreshDynamicTotpSecrets(): Promise<void> {
  try {
    const htmlRes = await fetchWithTimeout('https://open.spotify.com/', {
      headers: { 'user-agent': USER_AGENT },
    });
    if (!htmlRes.ok) return;
    const html = await htmlRes.text();
    const match = html.match(
      /https:\/\/open\.spotifycdn\.com\/cdn\/build\/web-player\/web-player\.[^"']+\.js/
    );
    if (!match) return;

    const jsRes = await fetchWithTimeout(match[0], {
      headers: { 'user-agent': USER_AGENT },
    }, 12000);
    if (!jsRes.ok) return;
    const js = await jsRes.text();

    const secretArrMatch = js.match(
      /\[\{secret:(['"`])((?:\\.|(?!\1).)+)\1,version:(\d+)\}/
    );
    if (secretArrMatch) {
      const secret = secretArrMatch[2].replace(/\\"/g, '"').replace(/\\\\/g, '\\');
      const version = Number(secretArrMatch[3]);
      if (secret && Number.isFinite(version)) {
        activeTotpSecrets = [{ secret, version }, ...FALLBACK_TOTP_SECRETS];
      }
    }

    for (const opName of Object.keys(PATHFINDER_HASHES)) {
      const opRegex = new RegExp(`"${opName}","query","([a-f0-9]{64})"`);
      const opMatch = js.match(opRegex);
      if (opMatch?.[1]) {
        PATHFINDER_HASHES[opName] = opMatch[1];
      }
    }
  } catch {
    // Keep existing secrets/hashes on transient network error
  }
}

async function fetchTokenWithSecret(
  entry: TotpSecretEntry,
  serverTimeSec: number | null
): Promise<{ accessToken: string; clientId: string; accessTokenExpirationTimestampMs: number }> {
  const key = deriveTotpKey(entry.secret);
  const totp = generateTotp(key, Date.now());
  const totpServer = serverTimeSec ? generateTotp(key, serverTimeSec * 1000) : totp;

  const qs = new URLSearchParams({
    reason: 'init',
    productType: 'web-player',
    totp,
    totpServer,
    totpVer: String(entry.version),
  });

  const res = await fetchWithTimeout(`https://open.spotify.com/api/token?${qs.toString()}`, {
    headers: {
      'user-agent': USER_AGENT,
      referer: 'https://open.spotify.com/',
      origin: 'https://open.spotify.com',
    },
  });

  if (!res.ok) {
    throw new Error(`Spotify token error ${res.status}`);
  }

  const json = (await res.json()) as {
    accessToken?: string;
    clientId?: string;
    accessTokenExpirationTimestampMs?: number;
  };
  if (!json.accessToken || !json.clientId) {
    throw new Error('Spotify token response missing accessToken');
  }

  return {
    accessToken: json.accessToken,
    clientId: json.clientId,
    accessTokenExpirationTimestampMs:
      json.accessTokenExpirationTimestampMs || Date.now() + 30 * 60 * 1000,
  };
}

async function obtainSpotifySession(forceRefresh = false): Promise<CachedSession> {
  if (!forceRefresh && sessionCache && Date.now() < sessionCache.expiresAt) {
    return sessionCache;
  }
  if (!forceRefresh && sessionPromise) {
    return sessionPromise;
  }

  sessionPromise = (async () => {
    try {
      let serverTimeSec: number | null = null;
      try {
        const stRes = await fetchWithTimeout('https://open.spotify.com/api/server-time', {
          headers: { 'user-agent': USER_AGENT },
        });
        if (stRes.ok) {
          const stJson = (await stRes.json()) as { serverTime?: number };
          if (typeof stJson.serverTime === 'number') {
            serverTimeSec = stJson.serverTime;
          }
        }
      } catch {
        serverTimeSec = null;
      }

      let tokenData: {
        accessToken: string;
        clientId: string;
        accessTokenExpirationTimestampMs: number;
      } | null = null;

      for (const entry of activeTotpSecrets) {
        try {
          tokenData = await fetchTokenWithSecret(entry, serverTimeSec);
          break;
        } catch {
          // try next secret
        }
      }

      if (!tokenData) {
        await refreshDynamicTotpSecrets();
        tokenData = await fetchTokenWithSecret(activeTotpSecrets[0], serverTimeSec);
      }

      const ctRes = await fetchWithTimeout('https://clienttoken.spotify.com/v1/clienttoken', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          'user-agent': USER_AGENT,
        },
        body: JSON.stringify({
          client_data: {
            client_version: '1.2.60.0',
            client_id: tokenData.clientId,
            js_sdk_data: {
              device_brand: 'unknown',
              device_model: 'unknown',
              os: 'linux',
              os_version: 'unknown',
              device_id: crypto.randomUUID(),
              device_type: 'computer',
            },
          },
        }),
      });

      let clientToken = '';
      if (ctRes.ok) {
        const ctJson = (await ctRes.json()) as { granted_token?: { token?: string } };
        clientToken = ctJson.granted_token?.token || '';
      }

      const nextSession: CachedSession = {
        accessToken: tokenData.accessToken,
        clientToken,
        clientId: tokenData.clientId,
        expiresAt: Math.min(
          tokenData.accessTokenExpirationTimestampMs - 60_000,
          Date.now() + 40 * 60 * 1000
        ),
      };
      sessionCache = nextSession;
      return nextSession;
    } finally {
      sessionPromise = null;
    }
  })();

  return sessionPromise;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function queryPathfinder(
  operationName: keyof typeof PATHFINDER_HASHES,
  variables: Record<string, unknown>,
  retryOnAuthError = true
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
  const session = await obtainSpotifySession(false);
  const sha256Hash = PATHFINDER_HASHES[operationName];

  const headers: Record<string, string> = {
    authorization: `Bearer ${session.accessToken}`,
    'app-platform': 'WebPlayer',
    'content-type': 'application/json',
    'user-agent': USER_AGENT,
    origin: 'https://open.spotify.com',
    referer: 'https://open.spotify.com/',
  };
  if (session.clientToken) {
    headers['client-token'] = session.clientToken;
  }

  const res = await fetchWithTimeout('https://api-partner.spotify.com/pathfinder/v2/query', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      operationName,
      variables,
      extensions: {
        persistedQuery: {
          version: 1,
          sha256Hash,
        },
      },
    }),
  });

  if ((res.status === 401 || res.status === 403) && retryOnAuthError) {
    await obtainSpotifySession(true);
    return queryPathfinder(operationName, variables, false);
  }

  if ((res.status === 400 || res.status === 404 || res.status === 412) && retryOnAuthError) {
    await refreshDynamicTotpSecrets();
    await obtainSpotifySession(true);
    return queryPathfinder(operationName, variables, false);
  }

  if ((res.status === 429 || res.status >= 500) && retryOnAuthError) {
    await new Promise((r) => setTimeout(r, 350));
    return queryPathfinder(operationName, variables, false);
  }

  if (!res.ok) {
    throw new Error(`Spotify Pathfinder ${operationName} failed with ${res.status}`);
  }

  const json = await res.json();
  if (json?.errors?.length && !json?.data) {
    const errMsg = String(json.errors[0]?.message || '');
    if (retryOnAuthError && /persistedQuery/i.test(errMsg)) {
      await refreshDynamicTotpSecrets();
      return queryPathfinder(operationName, variables, false);
    }
    throw new Error(errMsg || `Pathfinder ${operationName} GraphQL error`);
  }
  return json;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const spotifyEmbedEntityCache = new Map<string, { data: any; expiresAt: number }>();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const spotifyEmbedEntityInFlight = new Map<string, Promise<any | null>>();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchSpotifyEmbedEntity(type: string, id: string): Promise<any | null> {
  const safeType = encodeURIComponent(type);
  const safeId = encodeURIComponent(id);
  const cacheKey = `${type}:${id}`;
  const cached = spotifyEmbedEntityCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const existingFlight = spotifyEmbedEntityInFlight.get(cacheKey);
  if (existingFlight) {
    return existingFlight;
  }

  const promise = (async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let entity: any | null = null;
      const res = await fetchWithTimeout(
        `https://open.spotify.com/embed/${safeType}/${safeId}`,
        { headers: { 'user-agent': USER_AGENT } },
        5000
      );
      if (res.ok) {
        const html = await res.text();
        const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
        if (match?.[1]) {
          try {
            const parsed = JSON.parse(match[1]);
            entity = parsed?.props?.pageProps?.state?.data?.entity || null;
          } catch {
            entity = null;
          }
        }
        const htmlPreviewUrl = extractSpotifyPreviewUrlFromHtml(html);
        if (htmlPreviewUrl) {
          if (entity && typeof entity === 'object') {
            if (typeof entity.audioPreview?.url !== 'string' || !entity.audioPreview.url) {
              entity = { ...entity, audioPreview: { url: htmlPreviewUrl } };
            }
          } else {
            entity = {
              id,
              type,
              uri: `spotify:${type}:${id}`,
              audioPreview: { url: htmlPreviewUrl },
            };
          }
        }
      }

      // Fallback directly to official open.spotify.com/track/:id page if embed missed audioPreview
      if (type === 'track' && (!entity || !entity?.audioPreview?.url)) {
        try {
          const trackRes = await fetchWithTimeout(
            `https://open.spotify.com/track/${safeId}`,
            { headers: { 'user-agent': USER_AGENT } },
            4200
          );
          if (trackRes.ok) {
            const trackHtml = await trackRes.text();
            const trackPreviewUrl = extractSpotifyPreviewUrlFromHtml(trackHtml);
            if (trackPreviewUrl) {
              entity = entity && typeof entity === 'object'
                ? { ...entity, audioPreview: { url: trackPreviewUrl } }
                : {
                    id,
                    type: 'track',
                    uri: `spotify:track:${id}`,
                    audioPreview: { url: trackPreviewUrl },
                  };
            }
          }
        } catch {
          // keep embed entity if track page fetch fails
        }
      }

      if (entity) {
        if (spotifyEmbedEntityCache.size > 300) {
          const oldestKey = spotifyEmbedEntityCache.keys().next().value;
          if (oldestKey) spotifyEmbedEntityCache.delete(oldestKey);
        }
        spotifyEmbedEntityCache.set(cacheKey, {
          data: entity,
          expiresAt: Date.now() + 30 * 60 * 1000,
        });
      }
      return entity;
    } catch {
      return null;
    }
  })();

  spotifyEmbedEntityInFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    spotifyEmbedEntityInFlight.delete(cacheKey);
  }
}

interface SpotifyOembedMeta {
  title: string;
  thumbnailUrl: string;
  thumbnailWidth: number;
  thumbnailHeight: number;
  providerName: string;
  canonicalUrl: string;
  oembedApiUrl: string;
  embedUrl: string;
  type: SpotifyEntityType;
  id: string;
}

interface ResolvedSpotifyOembedBundle {
  oembed: SpotifyOembedMeta;
  track?: Track | null;
  album?: Album | null;
  playlist?: Playlist | null;
  artist?: Artist | null;
  relatedTracks: Track[];
  streamCandidates?: string[];
}

const spotifyOembedCache = new Map<string, { data: SpotifyOembedMeta; expiresAt: number }>();

async function fetchSpotifyOembedMetadata(
  parsed: ParsedSpotifyLink
): Promise<SpotifyOembedMeta | null> {
  const cacheKey = `${parsed.type}:${parsed.id}`;
  const cached = spotifyOembedCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  try {
    // Strictly fetch only the reconstructed official Spotify oEmbed endpoint
    const res = await fetchWithTimeout(
      parsed.oembedApiUrl,
      {
        headers: {
          'user-agent': USER_AGENT,
          accept: 'application/json',
        },
      },
      6000
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      title?: unknown;
      thumbnail_url?: unknown;
      thumbnail_width?: unknown;
      thumbnail_height?: unknown;
      provider_name?: unknown;
    };

    const rawTitle = typeof json?.title === 'string' ? decodeHtmlEntities(json.title).trim() : '';
    if (!rawTitle) return null;

    const thumbnailUrl = isSafeSpotifyThumbnailUrl(json?.thumbnail_url)
      ? json.thumbnail_url
      : SPOTIFY_FALLBACK_COVER_SVG;
    const thumbnailWidth =
      typeof json?.thumbnail_width === 'number' && Number.isFinite(json.thumbnail_width)
        ? json.thumbnail_width
        : 300;
    const thumbnailHeight =
      typeof json?.thumbnail_height === 'number' && Number.isFinite(json.thumbnail_height)
        ? json.thumbnail_height
        : 300;

    const meta: SpotifyOembedMeta = {
      title: rawTitle,
      thumbnailUrl,
      thumbnailWidth,
      thumbnailHeight,
      providerName:
        typeof json?.provider_name === 'string' && json.provider_name.trim()
          ? json.provider_name.trim()
          : 'Spotify',
      canonicalUrl: parsed.canonicalUrl,
      oembedApiUrl: parsed.oembedApiUrl,
      embedUrl: parsed.embedUrl,
      type: parsed.type,
      id: parsed.id,
    };

    if (spotifyOembedCache.size > 300) {
      const oldestKey = spotifyOembedCache.keys().next().value;
      if (oldestKey) spotifyOembedCache.delete(oldestKey);
    }
    spotifyOembedCache.set(cacheKey, {
      data: meta,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });
    return meta;
  } catch {
    return null;
  }
}

async function resolveSpotifyLinkEntity(
  parsed: ParsedSpotifyLink
): Promise<ResolvedSpotifyOembedBundle | null> {
  const oembedPromise = fetchSpotifyOembedMetadata(parsed);

  if (parsed.type === 'track' || parsed.type === 'episode') {
    const isEpisode = parsed.type === 'episode';
    const [oembed, pfResult, embedResult] = await Promise.all([
      oembedPromise,
      isEpisode
        ? Promise.resolve(null)
        : queryPathfinder('getTrack', { uri: `spotify:track:${parsed.id}` }).catch(() => null),
      fetchSpotifyEmbedEntity(parsed.type, parsed.id),
    ]);

    const normEmbed = embedResult ? normalizeSpotifyEmbedEntity(embedResult) : null;
    const previewUrl =
      typeof embedResult?.audioPreview?.url === 'string'
        ? embedResult.audioPreview.url
        : undefined;

    let track: Track | null = null;
    if (!isEpisode && pfResult?.data?.trackUnion) {
      const norm = normalizeSpotifyPathfinderTrack(pfResult.data.trackUnion, {
        previewUrl,
        coverUrl: normEmbed?.coverUrl || oembed?.thumbnailUrl,
        fallbackCoverUrl: oembed?.thumbnailUrl || normEmbed?.fallbackCoverUrl,
      });
      if (norm) {
        if (norm.artist === 'Spotify Artist' && normEmbed?.subtitle) {
          norm.artist = normEmbed.subtitle;
        }
        track = norm;
      }
    }

    if (!track && normEmbed) {
      track = {
        id: normEmbed.id,
        title: normEmbed.title || oembed?.title || 'Spotify Track',
        artist: normEmbed.subtitle || (isEpisode ? 'Spotify Podcast' : 'Spotify Artist'),
        album: normEmbed.subtitle || normEmbed.title || 'Single',
        coverUrl: normEmbed.coverUrl || oembed?.thumbnailUrl || SPOTIFY_FALLBACK_COVER_SVG,
        fallbackCoverUrl: oembed?.thumbnailUrl || normEmbed.fallbackCoverUrl,
        streamUrl: `/api/spotify/stream?id=${encodeURIComponent(normEmbed.id)}&title=${encodeURIComponent(normEmbed.title || oembed?.title || '')}&artist=${encodeURIComponent(normEmbed.subtitle || '')}${isEpisode ? '&type=episode' : ''}`,
        fallbackStreamUrl: normEmbed.previewUrl,
        quality: isEpisode ? 'Spotify Podcast' : 'Spotify Audio',
        duration:
          typeof embedResult?.duration === 'number' && embedResult.duration > 0
            ? Math.max(1, Math.round(embedResult.duration / 1000))
            : isEpisode
              ? 600
              : 200,
      };
    }

    if (!track && oembed) {
      // Fallback search by oEmbed title to discover artist/album metadata while preserving canonical ID & artwork
      const searchFallback = await runSpotifySearch(oembed.title, 6).catch(() => null);
      const exactMatch =
        searchFallback?.tracks.find((t) => t.id === parsed.id) || searchFallback?.tracks[0];
      track = {
        id: parsed.id,
        title: oembed.title,
        artist: exactMatch?.artist || (isEpisode ? 'Spotify Podcast' : 'Spotify Artist'),
        artistId: exactMatch?.artistId,
        album: exactMatch?.album || oembed.title,
        albumId: exactMatch?.albumId,
        coverUrl: exactMatch?.coverUrl || oembed.thumbnailUrl,
        fallbackCoverUrl: oembed.thumbnailUrl,
        streamUrl: `/api/spotify/stream?id=${encodeURIComponent(parsed.id)}&title=${encodeURIComponent(oembed.title)}&artist=${encodeURIComponent(exactMatch?.artist || '')}${isEpisode ? '&type=episode' : ''}`,
        fallbackStreamUrl: exactMatch?.fallbackStreamUrl,
        quality: isEpisode ? 'Spotify Podcast' : 'Spotify Audio',
        duration: exactMatch?.duration || (isEpisode ? 600 : 200),
      };
    }

    if (!track && !oembed) return null;

    const finalOembed: SpotifyOembedMeta = oembed || {
      title: track?.title || 'Spotify Track',
      thumbnailUrl: track?.coverUrl || SPOTIFY_FALLBACK_COVER_SVG,
      thumbnailWidth: 300,
      thumbnailHeight: 300,
      providerName: 'Spotify',
      canonicalUrl: parsed.canonicalUrl,
      oembedApiUrl: parsed.oembedApiUrl,
      embedUrl: parsed.embedUrl,
      type: parsed.type,
      id: parsed.id,
    };

    let relatedTracks: Track[] = [];
    let streamCandidates: string[] = [];
    if (track) {
      const relatedQuery =
        track.artist && track.artist !== 'Spotify Artist'
          ? `${track.title} ${track.artist}`
          : track.title;

      const [streamBundle, relatedSearch] = await Promise.all([
        resolvePlayableStream(
          track.id,
          track.title,
          track.artist,
          track.fallbackStreamUrl,
          isEpisode ? 'episode' : 'track',
          track.duration
        ).catch(() => null),
        runSpotifySearch(relatedQuery, 8).catch(() => null),
      ]);

      if (streamBundle && streamBundle.candidates.length > 0) {
        streamCandidates = streamBundle.candidates;
        const topUrl = streamCandidates[0];
        if (!track.fallbackStreamUrl && topUrl && /^https?:\/\//i.test(topUrl)) {
          track = { ...track, fallbackStreamUrl: topUrl };
        }
        if (topUrl && topUrl.startsWith('/api/spotify/stream/sc?scId=')) {
          const scId = topUrl.split('scId=')[1]?.replace(/[^0-9]/g, '') || '';
          if (scId) {
            void resolveSoundCloudAudioBuffer(scId).catch(() => {});
          }
        } else if (topUrl && topUrl.startsWith('/api/spotify/stream/gd?')) {
          void warmGdStreamUrlFromPath(topUrl);
        }
      } else if (track.fallbackStreamUrl && /^https?:\/\//i.test(track.fallbackStreamUrl)) {
        streamCandidates = [track.fallbackStreamUrl];
      }

      if (relatedSearch) {
        const pool = isEpisode && relatedSearch.episodes.length > 0
          ? relatedSearch.episodes
          : relatedSearch.tracks;
        relatedTracks = pool.filter((t) => t.id !== track!.id).slice(0, 8);
      }
    }

    return {
      oembed: finalOembed,
      track,
      relatedTracks,
      streamCandidates,
    };
  }

  if (parsed.type === 'album') {
    const [oembed, pfResult, embedResult] = await Promise.all([
      oembedPromise,
      queryPathfinder('getAlbum', {
        uri: `spotify:album:${parsed.id}`,
        locale: '',
        offset: 0,
        limit: 50,
      }).catch(() => null),
      fetchSpotifyEmbedEntity('album', parsed.id),
    ]);

    let album = pfResult?.data?.albumUnion
      ? normalizeSpotifyPathfinderAlbum(pfResult.data.albumUnion)
      : null;

    if (!album && embedResult) {
      const normEmbed = normalizeSpotifyEmbedEntity(embedResult);
      if (normEmbed) {
        album = {
          id: normEmbed.id,
          title: normEmbed.title || oembed?.title || 'Spotify Album',
          artist: normEmbed.subtitle || 'Spotify Artist',
          coverUrl: normEmbed.coverUrl || oembed?.thumbnailUrl || SPOTIFY_FALLBACK_COVER_SVG,
          fallbackCoverUrl: oembed?.thumbnailUrl || normEmbed.fallbackCoverUrl,
          year: 2024,
          tracks: normEmbed.tracks,
        };
      }
    }

    if (!album && !oembed) return null;
    if (!album && oembed) {
      const fallbackSearch = await runSpotifySearch(oembed.title, 10).catch(() => null);
      album = {
        id: parsed.id,
        title: oembed.title,
        artist: fallbackSearch?.albums[0]?.artist || fallbackSearch?.tracks[0]?.artist || 'Spotify Artist',
        coverUrl: oembed.thumbnailUrl,
        fallbackCoverUrl: oembed.thumbnailUrl,
        year: 2024,
        tracks: fallbackSearch?.tracks.slice(0, 10) || [],
      };
    }

    return {
      oembed: oembed || {
        title: album!.title,
        thumbnailUrl: album!.coverUrl,
        thumbnailWidth: 300,
        thumbnailHeight: 300,
        providerName: 'Spotify',
        canonicalUrl: parsed.canonicalUrl,
        oembedApiUrl: parsed.oembedApiUrl,
        embedUrl: parsed.embedUrl,
        type: parsed.type,
        id: parsed.id,
      },
      album,
      relatedTracks: album?.tracks || [],
    };
  }

  if (parsed.type === 'playlist') {
    const [oembed, pfResult, embedResult] = await Promise.all([
      oembedPromise,
      queryPathfinder('fetchPlaylist', {
        uri: `spotify:playlist:${parsed.id}`,
        offset: 0,
        limit: 50,
        enableWatchFeedEntrypoint: false,
      }).catch(() => null),
      fetchSpotifyEmbedEntity('playlist', parsed.id),
    ]);

    let playlist = pfResult?.data?.playlistV2
      ? normalizeSpotifyPathfinderPlaylist(pfResult.data.playlistV2)
      : null;
    const normEmbed = embedResult ? normalizeSpotifyEmbedEntity(embedResult) : null;

    if (playlist && playlist.tracks.length === 0 && normEmbed?.tracks.length) {
      playlist = { ...playlist, tracks: normEmbed.tracks };
    } else if (!playlist && normEmbed) {
      playlist = {
        id: normEmbed.id,
        title: normEmbed.title || oembed?.title || 'Spotify Playlist',
        description: normEmbed.subtitle || 'Spotify Playlist',
        coverUrl: normEmbed.coverUrl || oembed?.thumbnailUrl || SPOTIFY_FALLBACK_COVER_SVG,
        fallbackCoverUrl: oembed?.thumbnailUrl || normEmbed.fallbackCoverUrl,
        owner: 'Spotify',
        followers: `${normEmbed.tracks.length} tracks`,
        tracks: normEmbed.tracks,
        gradient: 'from-[#1e4a38] to-[#121212]',
      };
    }

    if (!playlist && !oembed) return null;
    if (!playlist && oembed) {
      const fallbackSearch = await runSpotifySearch(oembed.title, 10).catch(() => null);
      playlist = {
        id: parsed.id,
        title: oembed.title,
        description: 'Spotify Playlist',
        coverUrl: oembed.thumbnailUrl,
        fallbackCoverUrl: oembed.thumbnailUrl,
        owner: 'Spotify',
        followers: `${fallbackSearch?.tracks.length || 0} tracks`,
        tracks: fallbackSearch?.tracks.slice(0, 10) || [],
        gradient: 'from-[#1e4a38] to-[#121212]',
      };
    }

    return {
      oembed: oembed || {
        title: playlist!.title,
        thumbnailUrl: playlist!.coverUrl,
        thumbnailWidth: 300,
        thumbnailHeight: 300,
        providerName: 'Spotify',
        canonicalUrl: parsed.canonicalUrl,
        oembedApiUrl: parsed.oembedApiUrl,
        embedUrl: parsed.embedUrl,
        type: parsed.type,
        id: parsed.id,
      },
      playlist,
      relatedTracks: playlist?.tracks || [],
    };
  }

  // artist or show
  const isShow = parsed.type === 'show';
  const [oembed, pfResult, embedResult] = await Promise.all([
    oembedPromise,
    isShow
      ? Promise.resolve(null)
      : queryPathfinder('queryArtistOverview', {
          uri: `spotify:artist:${parsed.id}`,
          locale: '',
        }).catch(() => null),
    fetchSpotifyEmbedEntity(isShow ? 'show' : 'artist', parsed.id),
  ]);

  let artist =
    !isShow && pfResult?.data?.artistUnion
      ? normalizeSpotifyPathfinderArtist(pfResult.data.artistUnion)
      : null;
  const normEmbed = embedResult ? normalizeSpotifyEmbedEntity(embedResult) : null;

  if (artist && artist.topTracks.length === 0 && normEmbed?.tracks.length) {
    artist = { ...artist, topTracks: normEmbed.tracks };
  } else if (!artist && normEmbed) {
    artist = {
      id: normEmbed.id,
      name: isShow ? normEmbed.title : normEmbed.subtitle || normEmbed.title,
      avatarUrl: normEmbed.coverUrl || oembed?.thumbnailUrl || SPOTIFY_FALLBACK_COVER_SVG,
      fallbackAvatarUrl: oembed?.thumbnailUrl || normEmbed.fallbackCoverUrl,
      monthlyListeners: isShow ? 'Spotify Podcast' : 'Verified Spotify Artist',
      bio: normEmbed.subtitle || `${normEmbed.title} on Spotify.`,
      verified: true,
      topTracks: normEmbed.tracks,
      albums: [],
    };
  }

  if (!artist && !oembed) return null;
  if (!artist && oembed) {
    const fallbackSearch = await runSpotifySearch(oembed.title, 10).catch(() => null);
    artist = {
      id: parsed.id,
      name: oembed.title,
      avatarUrl: oembed.thumbnailUrl,
      fallbackAvatarUrl: oembed.thumbnailUrl,
      monthlyListeners: isShow ? 'Spotify Podcast' : 'Verified Spotify Artist',
      bio: `${oembed.title} on Spotify.`,
      verified: true,
      topTracks:
        (isShow ? fallbackSearch?.episodes : fallbackSearch?.tracks)?.slice(0, 10) || [],
      albums: [],
    };
  }

  return {
    oembed: oembed || {
      title: artist!.name,
      thumbnailUrl: artist!.avatarUrl,
      thumbnailWidth: 300,
      thumbnailHeight: 300,
      providerName: 'Spotify',
      canonicalUrl: parsed.canonicalUrl,
      oembedApiUrl: parsed.oembedApiUrl,
      embedUrl: parsed.embedUrl,
      type: parsed.type,
      id: parsed.id,
    },
    artist,
    relatedTracks: artist?.topTracks || [],
  };
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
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

function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const maxLen = lists.reduce((m, l) => Math.max(m, l.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const list of lists) {
      if (i < list.length) out.push(list[i]);
    }
  }
  return out;
}

async function fallbackCatalogSearch(searchTerm: string, limit = 20): Promise<SpotifySearchResultBundle> {
  const saavnData = await fetchWithTimeout(
    `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(searchTerm)}&limit=${Math.min(limit, 20)}`,
    {},
    3500
  )
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);

  const tracks: Track[] = [];
  if (Array.isArray(saavnData?.data?.results)) {
    for (const item of saavnData.data.results as Array<{
      id?: string;
      name?: string;
      duration?: number;
      year?: string;
      album?: { id?: string; name?: string };
      artists?: { primary?: Array<{ id?: string; name?: string }> };
      image?: Array<{ url?: string }>;
      downloadUrl?: Array<{ quality?: string; url?: string }>;
    }>) {
      const dl = Array.isArray(item.downloadUrl) ? item.downloadUrl : [];
      const streamUrl = dl.find((d) => d.quality === '320kbps')?.url || dl[dl.length - 1]?.url;
      if (!item.id || !item.name || !streamUrl) continue;
      const imgs = Array.isArray(item.image) ? item.image : [];
      const coverUrl = imgs[imgs.length - 1]?.url || imgs[0]?.url || SPOTIFY_FALLBACK_COVER_SVG;
      const artistNames =
        (item.artists?.primary || [])
          .map((a) => decodeHtmlEntities(a.name || '').trim())
          .filter(Boolean)
          .join(', ') || 'Unknown Artist';
      const decodedTitle = decodeHtmlEntities(String(item.name));
      const decodedAlbum = decodeHtmlEntities(item.album?.name || String(item.name));
      tracks.push({
        id: String(item.id),
        title: decodedTitle,
        artist: artistNames,
        artistId: item.artists?.primary?.[0]?.id,
        album: decodedAlbum,
        albumId: item.album?.id,
        coverUrl,
        fallbackCoverUrl: imgs[1]?.url || coverUrl,
        streamUrl,
        fallbackStreamUrl: streamUrl,
        quality: '320kbps AAC',
        duration: typeof item.duration === 'number' && item.duration > 0 ? item.duration : 200,
        releaseYear: item.year ? Number(item.year) || undefined : undefined,
      });
    }
  }

  return {
    tracks: dedupeById(tracks),
    artists: [],
    albums: [],
    playlists: [],
    episodes: [],
    shows: [],
  };
}

async function runSpotifySearch(searchTerm: string, limit = 20): Promise<SpotifySearchResultBundle> {
  const normalizedTerm = searchTerm.trim().toLowerCase();
  const key = `${normalizedTerm}:${limit}`;
  const cached = searchResultCache.get(key);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.data;
  }

  const existingFlight = searchInFlight.get(key);
  if (existingFlight) {
    return existingFlight;
  }

  const promise = (async (): Promise<SpotifySearchResultBundle> => {
    try {
      const pf = await queryPathfinder('searchDesktop', {
        searchTerm,
        offset: 0,
        limit,
        numberOfTopResults: 5,
        includeAudiobooks: false,
        includeArtistHasConcertsField: false,
        includePreReleases: true,
        includeAlbumPreReleases: false,
        includeAuthors: false,
        includeEpisodeContentRatingsV2: true,
        isPrefix: null,
        sectionFilters: ['GENERIC'],
      });

      const searchV2 = pf?.data?.searchV2 || {};
      const tracks: Track[] = dedupeById(
        (searchV2.tracksV2?.items || [])
          .map((item: unknown) => normalizeSpotifyPathfinderTrack(item))
          .filter((t: Track | null): t is Track => Boolean(t))
      );

      const artists: Artist[] = dedupeById(
        (searchV2.artists?.items || [])
          .map((item: unknown) => normalizeSpotifyPathfinderArtist(item))
          .filter((a: Artist | null): a is Artist => Boolean(a))
      );

      const albums: Album[] = dedupeById(
        (searchV2.albumsV2?.items || [])
          .map((item: unknown) => normalizeSpotifyPathfinderAlbum(item))
          .filter((a: Album | null): a is Album => Boolean(a))
      );

      const playlists: Playlist[] = dedupeById(
        (searchV2.playlists?.items || [])
          .map((item: unknown) => normalizeSpotifyPathfinderPlaylist(item))
          .filter((p: Playlist | null): p is Playlist => Boolean(p))
      );

      const episodes: Track[] = dedupeById(
        (searchV2.episodes?.items || [])
          .map((item: unknown) => normalizeSpotifyEpisodeTrack(item))
          .filter((e: Track | null): e is Track => Boolean(e))
      );

      const shows: Artist[] = dedupeById(
        (searchV2.podcasts?.items || [])
          .map((item: unknown) => normalizeSpotifyPodcastShow(item))
          .filter((s: Artist | null): s is Artist => Boolean(s))
      );

      let resolvedTracks = tracks;
      if (resolvedTracks.length < 4) {
        const fallback = await fallbackCatalogSearch(searchTerm, limit);
        if (fallback.tracks.length > 0) {
          resolvedTracks = dedupeById([...resolvedTracks, ...fallback.tracks]).slice(0, limit);
        }
      }

      const result: SpotifySearchResultBundle = {
        tracks: resolvedTracks,
        artists,
        albums,
        playlists,
        episodes,
        shows,
      };
      searchResultCache.set(key, { data: result, expiresAt: Date.now() + 5 * 60 * 1000 });
      return result;
    } catch {
      const fallback = await fallbackCatalogSearch(searchTerm, limit);
      if (fallback.tracks.length > 0) {
        searchResultCache.set(key, { data: fallback, expiresAt: Date.now() + 2 * 60 * 1000 });
      }
      return fallback;
    }
  })();

  searchInFlight.set(key, promise);
  try {
    return await promise;
  } finally {
    searchInFlight.delete(key);
  }
}

interface SoundCloudTranscoding {
  url: string;
  preset?: string;
  snipped?: boolean;
  format?: { protocol?: string; mime_type?: string };
}

interface SoundCloudTrackMeta {
  transcodings: SoundCloudTranscoding[];
  durationSec: number;
  trackAuthorization?: string;
  expiresAt: number;
}

const FALLBACK_SOUNDCLOUD_CLIENT_ID = 'Hpp4j7peQTPimFlKMjTX3y3mK2946b7y';
let soundCloudClientIdCache: { id: string; expiresAt: number } | null = null;
let soundCloudClientIdPromise: Promise<string> | null = null;
const scMetaCache = new Map<string, SoundCloudTrackMeta>();
const scBufferCache = new Map<string, { buffer: Buffer; contentType: string; createdAt: number }>();
const scBufferInFlight = new Map<
  string,
  Promise<{ buffer: Buffer; contentType: string } | null>
>();

type ResolvedSoundCloudTarget =
  | { kind: 'progressive'; url: string; contentType: string; expiresAt: number }
  | { kind: 'hls'; partUrls: string[]; contentType: string; expiresAt: number };

interface SoundCloudHlsSession {
  scId: string;
  contentType: string;
  totalParts: number;
  chunks: Array<Buffer | null>;
  done: boolean;
  failed: boolean;
  listeners: Set<() => void>;
  fullBufferPromise: Promise<{ buffer: Buffer; contentType: string } | null>;
}

const scResolvedTargetCache = new Map<string, ResolvedSoundCloudTarget>();
const scResolvedTargetInFlight = new Map<string, Promise<ResolvedSoundCloudTarget | null>>();
const scActiveHlsSessions = new Map<string, SoundCloudHlsSession>();
const MAX_SC_BUFFER_ENTRIES = 48;
const MAX_SC_BUFFER_TOTAL_BYTES = 200 * 1024 * 1024;

function setScBufferCacheEntry(scId: string, buffer: Buffer, contentType: string) {
  if (scBufferCache.has(scId)) {
    scBufferCache.delete(scId);
  }
  scBufferCache.set(scId, { buffer, contentType, createdAt: Date.now() });

  let totalBytes = 0;
  for (const entry of scBufferCache.values()) {
    totalBytes += entry.buffer.byteLength;
  }

  while (
    scBufferCache.size > MAX_SC_BUFFER_ENTRIES ||
    (totalBytes > MAX_SC_BUFFER_TOTAL_BYTES && scBufferCache.size > 1)
  ) {
    const oldestKey = scBufferCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = scBufferCache.get(oldestKey);
    if (evicted) totalBytes -= evicted.buffer.byteLength;
    scBufferCache.delete(oldestKey);
  }
}

function filterPlayableSoundCloudTranscodings(
  raw: SoundCloudTranscoding[] | undefined
): SoundCloudTranscoding[] {
  return (raw || []).filter((t) => {
    if (!t?.url || t.snipped) return false;
    if (isSoundCloudPreviewTranscodingUrl(t.url)) return false;
    const proto = t.format?.protocol;
    if (proto !== 'progressive' && proto !== 'hls') return false;
    const mime = (t.format?.mime_type || '').toLowerCase();
    const preset = (t.preset || '').toLowerCase();
    // Skip adaptive master playlists (abr_sq / audio/mpegurl) and unsupported ogg/opus HLS
    if (mime.includes('mpegurl') || preset.includes('abr_')) return false;
    if (proto === 'hls' && mime.includes('ogg')) return false;
    return true;
  });
}

interface ParsedRssEpisode {
  title: string;
  audioUrl: string;
  durationSec: number;
}
const podcastFeedCache = new Map<string, { episodes: ParsedRssEpisode[]; expiresAt: number }>();

async function getSoundCloudClientId(forceRefresh = false): Promise<string> {
  if (!forceRefresh && soundCloudClientIdCache && Date.now() < soundCloudClientIdCache.expiresAt) {
    return soundCloudClientIdCache.id;
  }
  if (!forceRefresh && soundCloudClientIdPromise) {
    return soundCloudClientIdPromise;
  }

  soundCloudClientIdPromise = (async () => {
    try {
      const htmlRes = await fetchWithTimeout(
        'https://soundcloud.com/',
        { headers: { 'user-agent': USER_AGENT } },
        4500
      );
      if (htmlRes.ok) {
        const html = await htmlRes.text();
        const scriptUrls = Array.from(
          html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"'\s]+\.js/g)
        ).map((m) => m[0]);
        const candidateScripts = scriptUrls.slice(-5).reverse();
        const fetchedScripts = await Promise.allSettled(
          candidateScripts.map((u) =>
            fetchWithTimeout(u, { headers: { 'user-agent': USER_AGENT } }, 4500).then((r) =>
              r.ok ? r.text() : ''
            )
          )
        );
        for (const res of fetchedScripts) {
          if (res.status !== 'fulfilled' || !res.value) continue;
          const match =
            res.value.match(/client_id\s*:\s*"([a-zA-Z0-9]{20,40})"/) ||
            res.value.match(/client_id=([a-zA-Z0-9]{20,40})/);
          if (match?.[1]) {
            soundCloudClientIdCache = {
              id: match[1],
              expiresAt: Date.now() + 6 * 60 * 60 * 1000,
            };
            return match[1];
          }
        }
      }
    } catch {
      // fall back to known working client_id
    }
    const fallbackId = soundCloudClientIdCache?.id || FALLBACK_SOUNDCLOUD_CLIENT_ID;
    soundCloudClientIdCache = {
      id: fallbackId,
      expiresAt: Date.now() + 15 * 60 * 1000,
    };
    return fallbackId;
  })();

  try {
    return await soundCloudClientIdPromise;
  } finally {
    soundCloudClientIdPromise = null;
  }
}

async function searchSoundCloudTracks(
  searchQuery: string,
  limit = 15,
  retryOnAuth = true
): Promise<
  Array<{
    id: string;
    title: string;
    artist: string;
    durationSec: number;
    transcodings: SoundCloudTranscoding[];
  }>
> {
  const clientId = await getSoundCloudClientId(false);
  const url = `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(
    searchQuery
  )}&client_id=${encodeURIComponent(clientId)}&limit=${limit}&offset=0`;
  const res = await fetchWithTimeout(url, { headers: { 'user-agent': USER_AGENT } }, 3500);
  if ((res.status === 401 || res.status === 403) && retryOnAuth) {
    await getSoundCloudClientId(true);
    return searchSoundCloudTracks(searchQuery, limit, false);
  }
  if (!res.ok) return [];
  const json = (await res.json()) as {
    collection?: Array<{
      id?: number | string;
      title?: string;
      duration?: number;
      policy?: string;
      streamable?: boolean;
      track_authorization?: string;
      user?: { username?: string };
      publisher_metadata?: { artist?: string };
      media?: { transcodings?: SoundCloudTranscoding[] };
    }>;
  };
  const items = Array.isArray(json?.collection) ? json.collection : [];
  const results: Array<{
    id: string;
    title: string;
    artist: string;
    durationSec: number;
    transcodings: SoundCloudTranscoding[];
  }> = [];

  for (const item of items) {
    if (!item?.id || !item?.title) continue;
    if (item.policy && item.policy !== 'ALLOW') continue;
    if (item.streamable === false) continue;
    const durationSec = typeof item.duration === 'number' ? Math.round(item.duration / 1000) : 0;
    const transcodings = filterPlayableSoundCloudTranscodings(item.media?.transcodings);
    if (transcodings.length === 0) continue;
    const scId = String(item.id);
    if (scMetaCache.size > 400) {
      const oldestKey = scMetaCache.keys().next().value;
      if (oldestKey) scMetaCache.delete(oldestKey);
    }
    scMetaCache.set(scId, {
      transcodings,
      durationSec,
      trackAuthorization:
        typeof item.track_authorization === 'string' ? item.track_authorization : undefined,
      expiresAt: Date.now() + 2 * 60 * 60 * 1000,
    });
    const artistLabel = [item.publisher_metadata?.artist, item.user?.username]
      .filter((s): s is string => Boolean(s && s.trim()))
      .join(', ');
    results.push({
      id: scId,
      title: item.title,
      artist: artistLabel,
      durationSec,
      transcodings,
    });
  }
  return results;
}

async function fetchWithBoundedConcurrency<T>(
  urls: string[],
  concurrency: number,
  fetcher: (url: string) => Promise<T>
): Promise<T[]> {
  const results: T[] = new Array(urls.length);
  let nextIdx = 0;
  const workerCount = Math.min(concurrency, urls.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (nextIdx < urls.length) {
        const idx = nextIdx++;
        results[idx] = await fetcher(urls[idx]);
      }
    })
  );
  return results;
}

async function fetchScSegmentWithRetry(segUrl: string): Promise<Buffer> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const segRes = await fetchWithTimeout(
        segUrl,
        { headers: { 'user-agent': USER_AGENT } },
        10000
      );
      if (segRes.ok) {
        const buf = Buffer.from(await segRes.arrayBuffer());
        const expectedLen = Number(segRes.headers.get('content-length') || 0);
        if (buf.byteLength === 0 || (expectedLen > 0 && buf.byteLength < expectedLen)) {
          lastErr = new Error(
            `Truncated segment (${buf.byteLength}/${expectedLen || 'unknown'} bytes)`
          );
        } else {
          return buf;
        }
      } else {
        lastErr = new Error(`Segment fetch failed (${segRes.status})`);
      }
    } catch (err) {
      lastErr = err;
    }
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 120 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Segment fetch failed');
}

async function resolveSoundCloudStreamTarget(
  scId: string
): Promise<ResolvedSoundCloudTarget | null> {
  const cachedTarget = scResolvedTargetCache.get(scId);
  if (cachedTarget && Date.now() < cachedTarget.expiresAt) {
    return cachedTarget;
  }

  const inFlightTarget = scResolvedTargetInFlight.get(scId);
  if (inFlightTarget) return inFlightTarget;

  const promise = (async (): Promise<ResolvedSoundCloudTarget | null> => {
    try {
      let clientId = await getSoundCloudClientId(false);
      let meta = scMetaCache.get(scId);
      if (!meta || Date.now() >= meta.expiresAt) {
        let trackRes = await fetchWithTimeout(
          `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(
            scId
          )}?client_id=${encodeURIComponent(clientId)}`,
          { headers: { 'user-agent': USER_AGENT } },
          4000
        );
        if (trackRes.status === 401 || trackRes.status === 403) {
          clientId = await getSoundCloudClientId(true);
          trackRes = await fetchWithTimeout(
            `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(
              scId
            )}?client_id=${encodeURIComponent(clientId)}`,
            { headers: { 'user-agent': USER_AGENT } },
            4000
          );
        }
        if (trackRes.ok) {
          const trackJson = (await trackRes.json()) as {
            duration?: number;
            track_authorization?: string;
            media?: { transcodings?: SoundCloudTranscoding[] };
          };
          const transcodings = filterPlayableSoundCloudTranscodings(trackJson.media?.transcodings);
          if (transcodings.length > 0) {
            meta = {
              transcodings,
              durationSec:
                typeof trackJson.duration === 'number' ? Math.round(trackJson.duration / 1000) : 0,
              trackAuthorization:
                typeof trackJson.track_authorization === 'string'
                  ? trackJson.track_authorization
                  : undefined,
              expiresAt: Date.now() + 2 * 60 * 60 * 1000,
            };
            scMetaCache.set(scId, meta);
          }
        }
      }
      if (!meta || meta.transcodings.length === 0) return null;

      const sortedTranscodings = [...meta.transcodings].sort((a, b) => {
        const rank = (t: SoundCloudTranscoding) => {
          if (t.format?.protocol === 'progressive' && t.format?.mime_type?.includes('mpeg')) return 6;
          if (t.format?.protocol === 'progressive') return 5;
          if (t.format?.protocol === 'hls' && t.format?.mime_type?.includes('mpeg')) return 4;
          if (t.preset?.includes('aac_160k') || t.format?.mime_type?.includes('mp4')) return 3;
          if (t.preset?.includes('aac_96k')) return 2;
          return 1;
        };
        return rank(b) - rank(a);
      });

      const buildTranscodingLinkUrl = (rawUrl: string, cid: string, auth?: string) => {
        const sep = rawUrl.includes('?') ? '&' : '?';
        const authParam = auth ? `&track_authorization=${encodeURIComponent(auth)}` : '';
        return `${rawUrl}${sep}client_id=${encodeURIComponent(cid)}${authParam}`;
      };

      const setCachedTarget = (target: ResolvedSoundCloudTarget) => {
        if (scResolvedTargetCache.size > 300) {
          const oldestKey = scResolvedTargetCache.keys().next().value;
          if (oldestKey) scResolvedTargetCache.delete(oldestKey);
        }
        scResolvedTargetCache.set(scId, target);
      };

      for (const transcoding of sortedTranscodings) {
        try {
          let streamLinkRes = await fetchWithTimeout(
            buildTranscodingLinkUrl(transcoding.url, clientId, meta.trackAuthorization),
            { headers: { 'user-agent': USER_AGENT } },
            4200
          );
          if (streamLinkRes.status === 401 || streamLinkRes.status === 403) {
            clientId = await getSoundCloudClientId(true);
            streamLinkRes = await fetchWithTimeout(
              buildTranscodingLinkUrl(transcoding.url, clientId, meta.trackAuthorization),
              { headers: { 'user-agent': USER_AGENT } },
              4200
            );
          }
          if (!streamLinkRes.ok) continue;
          const linkJson = (await streamLinkRes.json()) as { url?: string };
          if (!linkJson?.url) continue;

          if (transcoding.format?.protocol === 'progressive') {
            const target: ResolvedSoundCloudTarget = {
              kind: 'progressive',
              url: linkJson.url,
              contentType: transcoding.format?.mime_type?.includes('mp4')
                ? 'audio/mp4'
                : 'audio/mpeg',
              expiresAt: Date.now() + 10 * 60 * 1000,
            };
            setCachedTarget(target);
            return target;
          }

          let playlistUrl = linkJson.url;
          let m3u8Res = await fetchWithTimeout(
            playlistUrl,
            { headers: { 'user-agent': USER_AGENT } },
            5000
          );
          if (!m3u8Res.ok) continue;
          let playlistText = await m3u8Res.text();

          if (playlistText.includes('#EXT-X-STREAM-INF')) {
            const variantLine = playlistText
              .split(/\r?\n/)
              .map((l) => l.trim())
              .find((l) => l && !l.startsWith('#'));
            if (!variantLine) continue;
            playlistUrl = new URL(variantLine, playlistUrl).toString();
            m3u8Res = await fetchWithTimeout(
              playlistUrl,
              { headers: { 'user-agent': USER_AGENT } },
              5000
            );
            if (!m3u8Res.ok) continue;
            playlistText = await m3u8Res.text();
          }

          const partUrls: string[] = [];
          const initMatch = playlistText.match(/#EXT-X-MAP:URI="([^"]+)"/);
          if (initMatch?.[1]) {
            partUrls.push(new URL(initMatch[1], playlistUrl).toString());
          }
          for (const rawLine of playlistText.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line || line.startsWith('#')) continue;
            partUrls.push(new URL(line, playlistUrl).toString());
          }
          if (partUrls.length === 0) continue;

          // Reject snipped 19s-30s HLS preview playlists when the track is expected to be full length
          const playlistDurSec = sumHlsPlaylistDurationSec(playlistText);
          if (
            meta.durationSec >= 60 &&
            playlistDurSec > 0 &&
            playlistDurSec < Math.min(45, meta.durationSec * 0.45)
          ) {
            continue;
          }

          const contentType =
            initMatch || transcoding.format?.mime_type?.includes('mp4')
              ? 'audio/mp4'
              : 'audio/mpeg';
          const target: ResolvedSoundCloudTarget = {
            kind: 'hls',
            partUrls,
            contentType,
            expiresAt: Date.now() + 10 * 60 * 1000,
          };
          setCachedTarget(target);
          return target;
        } catch {
          // try next transcoding format
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  scResolvedTargetInFlight.set(scId, promise);
  try {
    return await promise;
  } finally {
    scResolvedTargetInFlight.delete(scId);
  }
}

function getOrStartSoundCloudHlsSession(
  scId: string,
  partUrls: string[],
  contentType: string
): SoundCloudHlsSession {
  const existing = scActiveHlsSessions.get(scId);
  if (existing && !existing.failed) {
    return existing;
  }

  const chunks: Array<Buffer | null> = new Array(partUrls.length).fill(null);
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const cb of listeners) cb();
  };

  let nextIdx = 0;
  const session: SoundCloudHlsSession = {
    scId,
    contentType,
    totalParts: partUrls.length,
    chunks,
    done: false,
    failed: false,
    listeners,
    fullBufferPromise: Promise.resolve(null),
  };

  session.fullBufferPromise = (async () => {
    try {
      const workerCount = Math.min(16, partUrls.length);
      await Promise.all(
        Array.from({ length: workerCount }, async () => {
          while (nextIdx < partUrls.length && !session.failed) {
            const idx = nextIdx++;
            const buf = await fetchScSegmentWithRetry(partUrls[idx]);
            chunks[idx] = buf;
            notify();
          }
        })
      );

      const completed = chunks.filter((c): c is Buffer => c !== null);
      if (completed.length !== partUrls.length) {
        session.failed = true;
        notify();
        return null;
      }

      const fullBuffer = Buffer.concat(completed);
      if (!isValidAudioBuffer(fullBuffer)) {
        session.failed = true;
        notify();
        return null;
      }

      setScBufferCacheEntry(scId, fullBuffer, contentType);
      session.done = true;
      notify();
      return { buffer: fullBuffer, contentType };
    } catch {
      session.failed = true;
      notify();
      return null;
    } finally {
      scActiveHlsSessions.delete(scId);
    }
  })();

  scActiveHlsSessions.set(scId, session);
  return session;
}

async function resolveSoundCloudAudioBuffer(
  scId: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cached = scBufferCache.get(scId);
  if (cached) {
    scBufferCache.delete(scId);
    scBufferCache.set(scId, cached);
    return { buffer: cached.buffer, contentType: cached.contentType };
  }

  const activeSession = scActiveHlsSessions.get(scId);
  if (activeSession && !activeSession.failed) {
    return activeSession.fullBufferPromise;
  }

  const inFlight = scBufferInFlight.get(scId);
  if (inFlight) return inFlight;

  const promise = (async (): Promise<{ buffer: Buffer; contentType: string } | null> => {
    try {
      const target = await resolveSoundCloudStreamTarget(scId);
      if (!target) return null;

      if (target.kind === 'progressive') {
        const audioRes = await fetchWithTimeout(
          target.url,
          { headers: { 'user-agent': USER_AGENT } },
          20000
        );
        if (!audioRes.ok) {
          scResolvedTargetCache.delete(scId);
          return null;
        }
        const buffer = Buffer.from(await audioRes.arrayBuffer());
        if (!isValidAudioBuffer(buffer)) return null;
        const contentType = audioRes.headers.get('content-type') || target.contentType;
        setScBufferCacheEntry(scId, buffer, contentType);
        return { buffer, contentType };
      }

      const session = getOrStartSoundCloudHlsSession(scId, target.partUrls, target.contentType);
      return await session.fullBufferPromise;
    } catch {
      return null;
    }
  })();

  scBufferInFlight.set(scId, promise);
  try {
    return await promise;
  } finally {
    scBufferInFlight.delete(scId);
  }
}

function serveBufferWithRange(
  req: express.Request,
  res: express.Response,
  buffer: Buffer,
  contentType: string
) {
  const total = buffer.byteLength;
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Vary', 'Range');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=3600');

  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
  if (rangeHeader) {
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/i);
    if (match) {
      let start = match[1] ? parseInt(match[1], 10) : 0;
      let end = match[2] ? parseInt(match[2], 10) : total - 1;
      if (!match[1] && match[2]) {
        const suffixLen = parseInt(match[2], 10);
        start = Math.max(0, total - suffixLen);
        end = total - 1;
      }
      start = Math.max(0, Math.min(start, total - 1));
      end = Math.max(start, Math.min(end, total - 1));
      const slice = buffer.subarray(start, end + 1);
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(slice.byteLength));
      return res.send(slice);
    }
  }

  res.status(200);
  res.setHeader('Content-Length', String(total));
  return res.send(buffer);
}

const GD_STUDIO_API_BASE = 'https://music-api.gdstudio.xyz/api.php';
const MAX_GD_CONCURRENCY = 3;
let activeGdRequests = 0;
const gdWaitQueue: Array<() => void> = [];

async function withGdStudioSlot<T>(task: () => Promise<T>): Promise<T> {
  if (activeGdRequests >= MAX_GD_CONCURRENCY) {
    await new Promise<void>((resolve) => gdWaitQueue.push(resolve));
  }
  activeGdRequests += 1;
  try {
    return await task();
  } finally {
    activeGdRequests -= 1;
    const next = gdWaitQueue.shift();
    if (next) next();
  }
}

interface GdSearchHit {
  id: string;
  urlId: string;
  name: string;
  artists: string;
  source: GdStudioSource;
}

interface ResolvedGdStream {
  url: string;
  size: number;
  bitrate: number;
  expiresAt: number;
}

const gdResolvedUrlCache = new Map<string, ResolvedGdStream>();
const gdResolvedUrlInFlight = new Map<string, Promise<ResolvedGdStream | null>>();

async function searchGdStudioTracks(
  searchQuery: string,
  source: GdStudioSource
): Promise<GdSearchHit[]> {
  if (!searchQuery.trim()) return [];
  return withGdStudioSlot(async () => {
    try {
      const qs = new URLSearchParams({
        types: 'search',
        source,
        name: searchQuery,
        count: '6',
        pages: '1',
      });
      const res = await fetchWithTimeout(
        `${GD_STUDIO_API_BASE}?${qs.toString()}`,
        { headers: { 'user-agent': USER_AGENT, accept: 'application/json' } },
        6500
      );
      if (!res.ok) return [];
      const json = (await res.json()) as unknown;
      if (!Array.isArray(json)) return [];
      const hits: GdSearchHit[] = [];
      for (const raw of json as Array<{
        id?: string | number;
        url_id?: string | number;
        name?: string;
        artist?: string[] | string;
      }>) {
        const idStr = raw?.id !== undefined && raw?.id !== null ? String(raw.id).trim() : '';
        const urlIdStr =
          raw?.url_id !== undefined && raw?.url_id !== null ? String(raw.url_id).trim() : idStr;
        const nameStr = typeof raw?.name === 'string' ? decodeHtmlEntities(raw.name).trim() : '';
        if (!urlIdStr || !nameStr) continue;
        const artistsStr = Array.isArray(raw?.artist)
          ? raw.artist.map((a) => decodeHtmlEntities(String(a || '')).trim()).filter(Boolean).join(', ')
          : typeof raw?.artist === 'string'
            ? decodeHtmlEntities(raw.artist).trim()
            : '';
        hits.push({
          id: idStr || urlIdStr,
          urlId: urlIdStr,
          name: nameStr,
          artists: artistsStr,
          source,
        });
      }
      return hits;
    } catch {
      return [];
    }
  });
}

async function resolveGdStudioStreamUrl(
  source: GdStudioSource,
  trackId: string,
  expectedDurationSec?: number,
  forceRefresh = false
): Promise<ResolvedGdStream | null> {
  const cacheKey = `${source}:${trackId}`;
  if (forceRefresh) {
    gdResolvedUrlCache.delete(cacheKey);
  }
  const cached = gdResolvedUrlCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    if (isTruncatedGdStreamSize(cached.size, cached.bitrate, expectedDurationSec)) {
      return null;
    }
    return cached;
  }

  const inFlight = gdResolvedUrlInFlight.get(cacheKey);
  if (inFlight) return inFlight;

  const promise = withGdStudioSlot(async (): Promise<ResolvedGdStream | null> => {
    for (const br of [320, 192]) {
      try {
        const qs = new URLSearchParams({
          types: 'url',
          source,
          id: trackId,
          br: String(br),
        });
        const res = await fetchWithTimeout(
          `${GD_STUDIO_API_BASE}?${qs.toString()}`,
          { headers: { 'user-agent': USER_AGENT, accept: 'application/json' } },
          7000
        );
        if (!res.ok) continue;
        const json = (await res.json()) as {
          url?: string;
          br?: number | string;
          size?: number | string;
        };
        const rawUrl = typeof json?.url === 'string' ? json.url.trim() : '';
        if (!isSafeGdUpstreamAudioUrl(rawUrl)) continue;
        const sizeNum = Number(json?.size || 0);
        const brNum = Number(json?.br || br) || br;

        // Reject 30s VIP trial clips when a full track is expected
        if (isTruncatedGdStreamSize(sizeNum, brNum, expectedDurationSec)) {
          return null;
        }

        const resolved: ResolvedGdStream = {
          url: rawUrl,
          size: Number.isFinite(sizeNum) ? sizeNum : 0,
          bitrate: brNum,
          expiresAt: Date.now() + 15 * 60 * 1000,
        };
        if (gdResolvedUrlCache.size > 200) {
          const oldestKey = gdResolvedUrlCache.keys().next().value;
          if (oldestKey) gdResolvedUrlCache.delete(oldestKey);
        }
        gdResolvedUrlCache.set(cacheKey, resolved);
        return resolved;
      } catch {
        // try fallback bitrate
      }
    }
    return null;
  });

  gdResolvedUrlInFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    gdResolvedUrlInFlight.delete(cacheKey);
  }
}

function warmGdStreamUrlFromPath(gdPath: string): Promise<ResolvedGdStream | null> {
  try {
    const parsed = new URL(gdPath, 'http://localhost');
    const sourceRaw = (parsed.searchParams.get('source') || '').trim().toLowerCase();
    const id = (parsed.searchParams.get('id') || '').trim();
    const durRaw = Number(parsed.searchParams.get('dur') || 0);
    if (!isAllowedGdSource(sourceRaw) || !id) return Promise.resolve(null);
    return resolveGdStudioStreamUrl(
      sourceRaw,
      id,
      Number.isFinite(durRaw) && durRaw > 0 ? Math.round(durRaw) : undefined
    ).catch(() => null);
  } catch {
    return Promise.resolve(null);
  }
}

function isAllowedExternalAudioUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host === '0.0.0.0' ||
      host === '::1' ||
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

function parseRssDurationSec(raw?: string): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  const parts = trimmed.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

async function fetchParsedPodcastFeed(feedUrl: string): Promise<ParsedRssEpisode[]> {
  const cached = podcastFeedCache.get(feedUrl);
  if (cached && Date.now() < cached.expiresAt) return cached.episodes;

  try {
    const res = await fetchWithTimeout(
      feedUrl,
      { headers: { 'user-agent': USER_AGENT, accept: 'application/rss+xml,application/xml,text/xml' } },
      4500
    );
    if (!res.ok) return [];
    const xml = await res.text();
    const episodes: ParsedRssEpisode[] = [];
    const itemMatches = xml.matchAll(/<item\b[\s\S]*?<\/item>/gi);
    for (const m of itemMatches) {
      const block = m[0];
      const enclosureMatch =
        block.match(/<enclosure[^>]*\burl=["']([^"']+)["'][^>]*>/i) ||
        block.match(/<media:content[^>]*\burl=["']([^"']+)["'][^>]*>/i);
      const audioUrl = enclosureMatch?.[1] ? decodeHtmlEntities(enclosureMatch[1]) : '';
      if (!audioUrl || !/^https?:\/\//i.test(audioUrl)) continue;
      const titleMatch = block.match(/<title>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))<\/title>/i);
      const epTitle = decodeHtmlEntities(titleMatch?.[1] || titleMatch?.[2] || '');
      if (!epTitle) continue;
      const durMatch = block.match(/<itunes:duration>([^<]+)<\/itunes:duration>/i);
      const durationSec = parseRssDurationSec(durMatch?.[1]);
      episodes.push({ title: epTitle, audioUrl, durationSec });
      if (episodes.length >= 40) break;
    }
    if (podcastFeedCache.size > 80) {
      const oldestKey = podcastFeedCache.keys().next().value;
      if (oldestKey) podcastFeedCache.delete(oldestKey);
    }
    podcastFeedCache.set(feedUrl, {
      episodes,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });
    return episodes;
  } catch {
    return [];
  }
}

async function resolvePlayableStream(
  id: string,
  title: string,
  artist: string,
  previewUrl?: string,
  mediaType: 'track' | 'episode' = 'track',
  targetDurationSec?: number,
  forceRefresh = false
): Promise<ResolvedStreamBundle> {
  const durBucket =
    typeof targetDurationSec === 'number' && Number.isFinite(targetDurationSec) && targetDurationSec > 0
      ? Math.round(targetDurationSec)
      : 0;
  const cacheKey = `${mediaType}:${id}:${title}:${artist}:${durBucket}`.toLowerCase();
  if (forceRefresh) {
    streamResolveCache.delete(cacheKey);
  }
  const cached = streamResolveCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.bundle;
  }

  const existingFlight = streamResolveInFlight.get(cacheKey);
  if (existingFlight) {
    return existingFlight;
  }

  const promise = (async (): Promise<ResolvedStreamBundle> => {
    const cleanedTitle = cleanSearchTitle(title) || title;
    const artistParts = artist
      .split(/[,&]/)
      .map((p) => p.trim())
      .filter(Boolean);
    const primaryArtist = artistParts[0] || '';
    const secondaryArtist = artistParts[1] || '';
    const query = `${cleanedTitle} ${primaryArtist}`.trim();
    const isSpotifyId = /^[a-zA-Z0-9]{20,24}$/.test(id);
    const isEpisode = mediaType === 'episode';

    interface RankedStream {
      url: string;
      score: number;
      isFullLength: boolean;
      artistVerified: boolean;
    }

    const candidates: RankedStream[] = [];
    const expectedFullTrack = !durBucket || durBucket >= 50;
    const hasTargetArtist = Boolean(artist && artist.trim());

    const addRankedCandidate = (
      url: string | undefined | null,
      baseScore: number,
      candidateDurSec?: number,
      artistVerified = true
    ) => {
      if (!url || typeof url !== 'string') return;
      if (!/^https?:\/\//i.test(url) && !url.startsWith('/api/spotify/')) return;
      if (isNonAudioMediaUrl(url)) return;

      const isPreview = isPreviewStreamUrl(url);
      const effectiveBaseScore = isOfficialSpotifyAudioUrl(url)
        ? Math.max(baseScore, 315)
        : baseScore;
      let adjustedScore = effectiveBaseScore + scoreStreamDurationMatch(candidateDurSec, durBucket);
      if (isPreview && expectedFullTrack) {
        adjustedScore -= 240;
      }
      const isFullLength =
        !isPreview &&
        (typeof candidateDurSec !== 'number' || candidateDurSec <= 0 || candidateDurSec >= 50);

      candidates.push({ url, score: adjustedScore, isFullLength, artistVerified });
    };

    const runPodcastRssSearch = async () => {
      const podSearchTerms = Array.from(
        new Set([artist, cleanedTitle].map((s) => s.trim()).filter(Boolean))
      ).slice(0, 2);
      const itunesPodResults = await Promise.allSettled(
        podSearchTerms.map((term) =>
          fetchWithTimeout(
            `https://itunes.apple.com/search?term=${encodeURIComponent(
              term
            )}&media=podcast&entity=podcast&limit=4`,
            {},
            3000
          ).then((r) => (r.ok ? r.json() : null))
        )
      );
      const feedUrls: Array<{ feedUrl: string; showName: string }> = [];
      const seenFeeds = new Set<string>();
      for (const r of itunesPodResults) {
        if (r.status !== 'fulfilled' || !Array.isArray(r.value?.results)) continue;
        for (const pod of r.value.results as Array<{
          feedUrl?: string;
          collectionName?: string;
          artistName?: string;
        }>) {
          if (!pod.feedUrl || seenFeeds.has(pod.feedUrl)) continue;
          seenFeeds.add(pod.feedUrl);
          feedUrls.push({
            feedUrl: pod.feedUrl,
            showName: pod.collectionName || pod.artistName || artist,
          });
          if (feedUrls.length >= 3) break;
        }
      }

      const feeds = await Promise.allSettled(
        feedUrls.map(async ({ feedUrl, showName }) => ({
          showName,
          episodes: await fetchParsedPodcastFeed(feedUrl),
        }))
      );
      for (const f of feeds) {
        if (f.status !== 'fulfilled') continue;
        for (const ep of f.value.episodes) {
          const matchEval = evaluateAudioCandidateMatch(ep.title, f.value.showName, title, artist);
          if (matchEval.titleMatched && matchEval.score >= 35) {
            const proxyUrl = `/api/spotify/stream/proxy?url=${encodeURIComponent(ep.audioUrl)}`;
            addRankedCandidate(
              proxyUrl,
              matchEval.score + 320,
              ep.durationSec || undefined,
              matchEval.artistMatched || !hasTargetArtist
            );
          }
        }
      }
    };

    const runSaavnSearch = async (searchQuery: string, minScore: number) => {
      if (!searchQuery || isEpisode) return;
      try {
        const res = await fetchWithTimeout(
          `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(searchQuery)}&limit=10`,
          {},
          3200
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          data?: {
            results?: Array<{
              name?: string;
              duration?: number;
              artists?: {
                primary?: Array<{ name?: string }>;
                featured?: Array<{ name?: string }>;
                all?: Array<{ name?: string }>;
              };
              downloadUrl?: Array<{ quality?: string; url?: string }>;
            }>;
          };
        };
        if (!Array.isArray(json?.data?.results)) return;
        for (const item of json.data.results) {
          const dl = Array.isArray(item.downloadUrl) ? item.downloadUrl : [];
          const bestDl =
            dl.find((d) => d.quality === '320kbps')?.url ||
            dl[dl.length - 1]?.url ||
            null;
          if (!bestDl || !/^https?:\/\//i.test(bestDl)) continue;

          // Use ONLY performing artists (primary + featured), NOT artists.all which lists
          // original songwriters/composers on fake cover versions (e.g. Nyae, Atlantic Lights, Joongle)
          const performingArtists = [
            ...(item.artists?.primary || []),
            ...(item.artists?.featured || []),
          ];
          const artistNames = Array.from(
            new Set(
              performingArtists
                .map((a) => decodeHtmlEntities(a.name || '').trim())
                .filter(Boolean)
            )
          ).join(', ');
          const candName = decodeHtmlEntities(item.name || '');

          const matchEval = evaluateAudioCandidateMatch(candName, artistNames, title, artist);
          if (!matchEval.titleMatched || matchEval.hasUnrequestedNoise) continue;
          if (hasTargetArtist && !matchEval.artistMatched) continue;
          if (matchEval.score < minScore) continue;

          const durSec = typeof item.duration === 'number' ? item.duration : undefined;
          if (durSec && durBucket >= 60 && durSec > Math.max(durBucket * 1.75, durBucket + 180)) {
            continue;
          }
          const fullBonus = !durSec || durSec >= 50 ? 260 : 0;
          addRankedCandidate(bestDl, matchEval.score + fullBonus, durSec, true);
        }
      } catch {
        // ignore transient provider timeout
      }
    };

    const runSoundCloudSearch = async (searchQuery: string, minScore: number) => {
      if (!searchQuery) return;
      try {
        const items = await searchSoundCloudTracks(searchQuery, 20);
        if (!Array.isArray(items)) return;
        for (const item of items) {
          if (!isEpisode && item.durationSec > 0) {
            if (item.durationSec < 50 || item.durationSec > 900) continue;
            if (
              durBucket >= 60 &&
              (item.durationSec > Math.max(durBucket * 1.75, durBucket + 180) ||
                item.durationSec < durBucket * 0.5)
            ) {
              continue;
            }
          }
          const matchEval = evaluateAudioCandidateMatch(item.title, item.artist, title, artist);
          if (!matchEval.titleMatched) continue;
          if (!isEpisode && matchEval.hasUnrequestedNoise) continue;

          // Allow distinctive multi-word exact-title + tight-duration SoundCloud fan re-uploads
          // (e.g. underground Phonk tracks uploaded without artist tag) strictly as non-fast-return fallback
          const normCleanTarget = normalizeComparableText(cleanedTitle);
          const cleanWordCount = normCleanTarget.split(' ').filter(Boolean).length;
          const isExactDistinctiveReupload =
            !isEpisode &&
            !matchEval.artistMatched &&
            matchEval.titleScore >= 120 &&
            cleanWordCount >= 2 &&
            normCleanTarget.length >= 10 &&
            durBucket >= 50 &&
            item.durationSec > 0 &&
            Math.abs(item.durationSec - durBucket) <= 6;

          if (!isEpisode && hasTargetArtist && !matchEval.artistMatched && !isExactDistinctiveReupload) {
            continue;
          }
          if (!isExactDistinctiveReupload && matchEval.score < minScore) continue;

          const scProxyUrl = `/api/spotify/stream/sc?scId=${encodeURIComponent(item.id)}`;
          const candidateBaseScore = isExactDistinctiveReupload
            ? 230
            : matchEval.score + 225;
          addRankedCandidate(
            scProxyUrl,
            candidateBaseScore,
            item.durationSec || undefined,
            isExactDistinctiveReupload ? false : matchEval.artistMatched || !hasTargetArtist
          );
        }
      } catch {
        // ignore transient provider timeout
      }
    };

    const runGdStudioSearch = async (searchQuery: string, minScore: number) => {
      if (!searchQuery || isEpisode) return;
      const [jooxHits, neteaseHits] = await Promise.all([
        searchGdStudioTracks(searchQuery, 'joox'),
        searchGdStudioTracks(searchQuery, 'netease'),
      ]);

      let prewarmedTop = false;
      const sourceBuckets: Array<{ source: GdStudioSource; hits: GdSearchHit[]; bonus: number }> = [
        { source: 'joox', hits: jooxHits, bonus: 315 },
        { source: 'netease', hits: neteaseHits, bonus: 305 },
      ];

      for (const { source, hits, bonus } of sourceBuckets) {
        for (const hit of hits) {
          const matchEval = evaluateAudioCandidateMatch(hit.name, hit.artists, title, artist);
          if (!matchEval.titleMatched || matchEval.hasUnrequestedNoise) continue;
          if (hasTargetArtist && !matchEval.artistMatched) continue;
          if (matchEval.score < minScore) continue;

          const gdProxyPath = buildGdStreamProxyPath(source, hit.urlId, durBucket || undefined);
          // Rank full 320kbps studio masters cleanly above fan re-uploads & 30s previews
          addRankedCandidate(gdProxyPath, matchEval.score + bonus, durBucket || 200, true);

          if (!prewarmedTop) {
            prewarmedTop = true;
            // Warm upstream 320kbps CDN URL immediately so <audio> starts fast on click
            void resolveGdStudioStreamUrl(source, hit.urlId, durBucket || undefined).catch(() => {});
          }
          break; // keep 1 best hit per GD source so joox + netease back each other up
        }
      }
    };

    const runSecondaryProviderSearch = async (searchQuery: string, minScore: number) => {
      if (!searchQuery) return;
      const [audiusRes, deezerRes, itunesRes] = await Promise.allSettled([
        isEpisode
          ? Promise.resolve(null)
          : fetchWithTimeout(
              `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(
                searchQuery
              )}&limit=6`,
              {},
              1900
            ).then((r) => (r.ok ? r.json() : null)),
        isEpisode
          ? Promise.resolve(null)
          : fetchWithTimeout(
              `https://api.deezer.com/search?q=${encodeURIComponent(searchQuery)}&limit=8`,
              {},
              1900
            ).then((r) => (r.ok ? r.json() : null)),
        fetchWithTimeout(
          `https://itunes.apple.com/search?term=${encodeURIComponent(searchQuery)}&media=${
            isEpisode ? 'podcast' : 'music'
          }&limit=8`,
          {},
          1900
        ).then((r) => (r.ok ? r.json() : null)),
      ]);

      // Audius decentralized full tracks (proxied with CORS + Range)
      if (audiusRes.status === 'fulfilled' && Array.isArray(audiusRes.value?.data)) {
        for (const item of audiusRes.value.data as Array<{
          id?: string;
          title?: string;
          duration?: number;
          is_streamable?: boolean;
          stream?: { url?: string };
          user?: { name?: string };
        }>) {
          if (!item.id || !item.title) continue;
          if (item.is_streamable === false || !item.stream?.url) continue;
          const durSec = typeof item.duration === 'number' ? item.duration : 0;
          if (durSec > 0 && (durSec < 50 || durSec > 900)) continue;
          if (
            durSec > 0 &&
            durBucket >= 60 &&
            durSec > Math.max(durBucket * 1.75, durBucket + 180)
          ) {
            continue;
          }
          // On Audius, require the uploader account itself to match the target artist
          // (avoiding fan re-uploads & dead decentralized nodes for major-label tracks)
          const uploaderName = item.user?.name || '';
          const uploaderEval = evaluateAudioCandidateMatch(title, uploaderName, title, artist);
          if (hasTargetArtist && !uploaderEval.artistMatched) continue;

          const matchEval = evaluateAudioCandidateMatch(
            item.title,
            uploaderName,
            title,
            artist
          );
          if (!matchEval.titleMatched || matchEval.hasUnrequestedNoise) continue;
          if (hasTargetArtist && !matchEval.artistMatched) continue;
          if (matchEval.score < minScore) continue;

          const rawAudiusStream = /^https:\/\//i.test(item.stream.url)
            ? item.stream.url
            : `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(
                item.id
              )}/stream`;
          const proxyUrl = `/api/spotify/stream/proxy?url=${encodeURIComponent(rawAudiusStream)}`;
          addRankedCandidate(proxyUrl, matchEval.score + 160, durSec || undefined, true);
        }
      }

      // Deezer official licensed audio previews (CORS-enabled MP3, artist-verified fallback)
      if (deezerRes.status === 'fulfilled' && Array.isArray(deezerRes.value?.data)) {
        for (const item of deezerRes.value.data as Array<{
          title?: string;
          title_short?: string;
          preview?: string;
          artist?: { name?: string };
        }>) {
          if (!item.preview || !/^https?:\/\//i.test(item.preview)) continue;
          const matchEval = evaluateAudioCandidateMatch(
            item.title || item.title_short || '',
            item.artist?.name || '',
            title,
            artist
          );
          if (!matchEval.titleMatched || matchEval.hasUnrequestedNoise) continue;
          if (hasTargetArtist && !matchEval.artistMatched) continue;
          if (matchEval.score < Math.max(40, minScore - 15)) continue;

          const proxiedDeezerUrl = `/api/spotify/stream/proxy?url=${encodeURIComponent(item.preview)}`;
          addRankedCandidate(proxiedDeezerUrl, matchEval.score + 90, 30, true);
        }
      }

      // iTunes official 30s audio preview fallback (skip .m4v videos and wrong artists!)
      if (itunesRes.status === 'fulfilled' && Array.isArray(itunesRes.value?.results)) {
        for (const item of itunesRes.value.results as Array<{
          trackName?: string;
          artistName?: string;
          previewUrl?: string;
        }>) {
          if (!item.previewUrl || !/^https?:\/\//i.test(item.previewUrl)) continue;
          if (isNonAudioMediaUrl(item.previewUrl)) continue;
          const matchEval = evaluateAudioCandidateMatch(
            item.trackName || '',
            item.artistName || '',
            title,
            artist
          );
          if (!matchEval.titleMatched || matchEval.hasUnrequestedNoise) continue;
          if (hasTargetArtist && !matchEval.artistMatched) continue;
          if (matchEval.score < Math.max(40, minScore - 15)) continue;

          addRankedCandidate(item.previewUrl, matchEval.score + 60, 30, true);
        }
      }
    };

    const runProviderSearch = async (searchQuery: string, minScore: number) => {
      if (!searchQuery) return;
      await Promise.allSettled([
        runSaavnSearch(searchQuery, minScore),
        runSoundCloudSearch(searchQuery, minScore),
        runSecondaryProviderSearch(searchQuery, minScore),
      ]);
    };

    const buildBundleFromCandidates = (): ResolvedStreamBundle => {
      const orderedUrls = selectDiverseStreamCandidates(candidates, 5);
      return {
        streamUrl: orderedUrls[0] || null,
        fallbackStreamUrl: orderedUrls[1] || null,
        candidates: orderedUrls,
      };
    };

    const cacheBundle = (bundle: ResolvedStreamBundle) => {
      if (bundle.streamUrl) {
        streamResolveCache.set(cacheKey, {
          bundle,
          expiresAt: Date.now() + computeStreamBundleCacheTtlMs(bundle.candidates),
        });
      }
    };

    if (previewUrl && /^https?:\/\//i.test(previewUrl)) {
      addRankedCandidate(
        previewUrl,
        isOfficialSpotifyAudioUrl(previewUrl) ? 315 : 120,
        30,
        true
      );
    }

    if (isEpisode) {
      const [_, __, embedPrimary] = await Promise.all([
        runPodcastRssSearch(),
        query ? runSoundCloudSearch(query, 45) : Promise.resolve(),
        !previewUrl && isSpotifyId ? fetchSpotifyEmbedEntity('episode', id) : Promise.resolve(null),
      ]);
      if (typeof embedPrimary?.audioPreview?.url === 'string') {
        addRankedCandidate(
          embedPrimary.audioPreview.url,
          isOfficialSpotifyAudioUrl(embedPrimary.audioPreview.url) ? 315 : 140,
          30,
          true
        );
      }
      if (!shouldFastReturnStreamCandidates(candidates) && query) {
        await runSecondaryProviderSearch(query, 40);
      }
    } else if (query) {
      // Launch primary full-track providers AND official Spotify Track/Embed audio API in parallel at ms 0!
      const saavnPromise = runSaavnSearch(query, 75).then(() => 'saavn' as const);
      const scPromise = runSoundCloudSearch(query, 75).then(() => 'sc' as const);
      const spotifyEmbedPromise =
        isSpotifyId && !isOfficialSpotifyAudioUrl(previewUrl)
          ? fetchSpotifyEmbedEntity('track', id)
              .then((embedEntity) => {
                const officialUrl =
                  typeof embedEntity?.audioPreview?.url === 'string'
                    ? embedEntity.audioPreview.url
                    : null;
                if (officialUrl) {
                  addRankedCandidate(
                    officialUrl,
                    isOfficialSpotifyAudioUrl(officialUrl) ? 315 : 130,
                    30,
                    true
                  );
                }
                return embedEntity;
              })
              .catch(() => null)
          : Promise.resolve(null);

      const firstWinner = await Promise.race([saavnPromise, scPromise]);

      if (shouldFastReturnStreamCandidates(candidates)) {
        if (firstWinner === 'sc') {
          // Give Saavn a brief 160ms grace window in case it has an ultra-fast direct AAC CDN URL
          await Promise.race([
            saavnPromise,
            new Promise<void>((resolve) => setTimeout(resolve, 160)),
          ]);
        }
        const fastBundle = buildBundleFromCandidates();
        cacheBundle(fastBundle);

        // Let the slower primary provider + Spotify embed finish asynchronously to enrich fallback candidates
        const trailingPromise = firstWinner === 'saavn' ? scPromise : saavnPromise;
        void Promise.allSettled([trailingPromise, spotifyEmbedPromise]).then(() => {
          const enriched = buildBundleFromCandidates();
          if (enriched.candidates.length > fastBundle.candidates.length) {
            cacheBundle(enriched);
          }
        });
        return fastBundle;
      }

      // First finisher had no verified full-length hit; wait for the other primary provider
      await (firstWinner === 'saavn' ? scPromise : saavnPromise);

      if (shouldFastReturnStreamCandidates(candidates)) {
        const fastSecondBundle = buildBundleFromCandidates();
        cacheBundle(fastSecondBundle);
        void Promise.allSettled([
          spotifyEmbedPromise,
          runSecondaryProviderSearch(query, 65),
        ]).then(() => {
          const enriched = buildBundleFromCandidates();
          if (enriched.candidates.length > fastSecondBundle.candidates.length) {
            cacheBundle(enriched);
          }
        });
        return fastSecondBundle;
      }

      // Neither primary provider had a verified full hit on pass 1:
      // Query GD Studio (Joox/NetEase full-length 320kbps masters) in parallel with broader
      // Saavn & SoundCloud queries BEFORE ever settling for a 30s mid-song preview!
      const asciiTitle = normalizeComparableText(cleanedTitle);
      const asciiPrimaryArtist = normalizeComparableText(primaryArtist);
      const asciiQuery = `${asciiTitle} ${asciiPrimaryArtist}`.trim();
      const secondaryQuery = secondaryArtist ? `${cleanedTitle} ${secondaryArtist}`.trim() : '';
      const artistFirstQuery =
        primaryArtist && cleanedTitle ? `${primaryArtist} ${cleanedTitle}`.trim() : '';
      const retryFullQueries = Array.from(
        new Set(
          [asciiQuery, secondaryQuery, artistFirstQuery]
            .map((q) => q.trim())
            .filter((q) => q && q.toLowerCase() !== query.toLowerCase())
        )
      ).slice(0, 2);

      await Promise.allSettled([
        runGdStudioSearch(query, 65),
        ...retryFullQueries.map((rq) =>
          Promise.allSettled([runSaavnSearch(rq, 65), runSoundCloudSearch(rq, 65)])
        ),
      ]);

      if (shouldFastReturnStreamCandidates(candidates)) {
        const fullRetryBundle = buildBundleFromCandidates();
        cacheBundle(fullRetryBundle);
        void Promise.allSettled([spotifyEmbedPromise, runSecondaryProviderSearch(query, 65)]).then(
          () => {
            const enriched = buildBundleFromCandidates();
            if (enriched.candidates.length > fullRetryBundle.candidates.length) {
              cacheBundle(enriched);
            }
          }
        );
        return fullRetryBundle;
      }

      // Still no full track from Saavn/SoundCloud — collect Spotify Embed API & secondary providers (Audius full tracks + previews)
      await Promise.allSettled([
        Promise.race([
          spotifyEmbedPromise,
          new Promise<void>((resolve) => setTimeout(resolve, 750)),
        ]),
        runSecondaryProviderSearch(query, 65),
      ]);

      if (shouldFastReturnWithSpotifyPreview(candidates) && !candidates.some((c) => c.isFullLength)) {
        const fastSpotifyBundle = buildBundleFromCandidates();
        cacheBundle(fastSpotifyBundle);
        return fastSpotifyBundle;
      }
    } else if (!previewUrl && isSpotifyId) {
      const embedPrimary = await fetchSpotifyEmbedEntity('track', id);
      if (typeof embedPrimary?.audioPreview?.url === 'string') {
        addRankedCandidate(
          embedPrimary.audioPreview.url,
          isOfficialSpotifyAudioUrl(embedPrimary.audioPreview.url) ? 315 : 130,
          30,
          true
        );
      }
    }

    if (!previewUrl && isSpotifyId && candidates.length === 0) {
      const embedOther = await fetchSpotifyEmbedEntity(isEpisode ? 'track' : 'episode', id);
      if (typeof embedOther?.audioPreview?.url === 'string') {
        addRankedCandidate(embedOther.audioPreview.url, 130, 30, true);
      }
    }

    const bundle = buildBundleFromCandidates();
    cacheBundle(bundle);
    return bundle;
  })();

  streamResolveInFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    streamResolveInFlight.delete(cacheKey);
  }
}

interface WarmTrackPayload {
  id?: string;
  title?: string;
  artist?: string;
  duration?: number;
  fallbackStreamUrl?: string;
  type?: string;
}

async function warmTracksWithConcurrency(
  items: WarmTrackPayload[],
  concurrency = 4,
  preStitchScCount = 2
): Promise<Record<string, string[]>> {
  const streams: Record<string, string[]> = {};
  let nextIdx = 0;
  let scPreWarmed = 0;

  const worker = async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      const t = items[idx];
      const rawId = String(t?.id || '').trim();
      const id = extractSpotifyId(rawId);
      if (!id && !t?.title) continue;
      try {
        const bundle = await resolvePlayableStream(
          id,
          String(t?.title || ''),
          String(t?.artist || ''),
          typeof t?.fallbackStreamUrl === 'string' ? t.fallbackStreamUrl : undefined,
          t?.type === 'episode' ? 'episode' : 'track',
          typeof t?.duration === 'number' && Number.isFinite(t.duration) && t.duration > 0
            ? Math.round(t.duration)
            : undefined
        );
        if (bundle.candidates.length > 0 && rawId) {
          streams[rawId] = bundle.candidates;
          const topUrl = bundle.candidates[0];
          if (scPreWarmed < preStitchScCount && topUrl.startsWith('/api/spotify/stream/sc?scId=')) {
            const scId = topUrl.split('scId=')[1]?.replace(/[^0-9]/g, '') || '';
            if (scId) {
              scPreWarmed += 1;
              void resolveSoundCloudAudioBuffer(scId).catch(() => {});
            }
          } else if (scPreWarmed < preStitchScCount && topUrl.startsWith('/api/spotify/stream/gd?')) {
            scPreWarmed += 1;
            void warmGdStreamUrlFromPath(topUrl);
          }
        }
      } catch {
        // ignore individual warm failure
      }
    }
  };

  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return streams;
}

interface ResolvedLyricsBundle {
  syncedLyrics: LyricLine[];
  lyrics: string[];
  instrumental: boolean;
  source: 'lrclib' | 'lyrics.ovh' | null;
}

const lyricsCache = new Map<string, { bundle: ResolvedLyricsBundle; expiresAt: number }>();
const lyricsInFlight = new Map<string, Promise<ResolvedLyricsBundle>>();

async function resolveTrackLyrics(
  title: string,
  artist: string,
  album?: string,
  durationSec?: number
): Promise<ResolvedLyricsBundle> {
  const { cleanTitle, primaryArtist } = cleanLyricLookupQuery(title, artist);
  if (!cleanTitle) {
    return { syncedLyrics: [], lyrics: [], instrumental: false, source: null };
  }

  const cacheKey = `${cleanTitle.toLowerCase()}::${primaryArtist.toLowerCase()}`;
  const cached = lyricsCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.bundle;
  }

  const existing = lyricsInFlight.get(cacheKey);
  if (existing) return existing;

  const promise = (async (): Promise<ResolvedLyricsBundle> => {
    const lrclibHeaders = {
      'user-agent': 'SpotifyWebPlayer/1.0 (https://github.com/spotify)',
      accept: 'application/json',
    };

    const buildFromLrclib = (rec: LrclibRecord): ResolvedLyricsBundle => {
      const synced = parseSyncedLrc(rec.syncedLyrics);
      const plain =
        synced.length > 0
          ? synced.map((l) => l.text)
          : parsePlainLyrics(rec.plainLyrics);
      return {
        syncedLyrics: synced,
        lyrics: plain,
        instrumental: Boolean(rec.instrumental && synced.length === 0 && plain.length === 0),
        source: synced.length > 0 || plain.length > 0 ? 'lrclib' : null,
      };
    };

    const collectedRecords: LrclibRecord[] = [];
    const seenIds = new Set<number>();
    const addRecords = (items: unknown) => {
      const arr = Array.isArray(items) ? items : items && typeof items === 'object' ? [items] : [];
      for (const item of arr as LrclibRecord[]) {
        if (!item || typeof item !== 'object') continue;
        if (typeof item.id === 'number') {
          if (seenIds.has(item.id)) continue;
          seenIds.add(item.id);
        }
        collectedRecords.push(item);
      }
    };

    // Pass 1: Parallel exact /api/get + combined /api/search on LRCLIB (~200-400ms)
    const exactQs = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: primaryArtist || artist || '',
    });
    if (album && album.trim()) exactQs.set('album_name', album.trim());
    if (typeof durationSec === 'number' && durationSec > 0) {
      exactQs.set('duration', String(Math.round(durationSec)));
    }

    const searchQ = [cleanTitle, primaryArtist].filter(Boolean).join(' ').trim();
    const [exactRes, searchRes] = await Promise.allSettled([
      primaryArtist
        ? fetchWithTimeout(
            `https://lrclib.net/api/get?${exactQs.toString()}`,
            { headers: lrclibHeaders },
            3500
          ).then((r) => (r.ok ? r.json() : null))
        : Promise.resolve(null),
      fetchWithTimeout(
        `https://lrclib.net/api/search?q=${encodeURIComponent(searchQ)}`,
        { headers: lrclibHeaders },
        3500
      ).then((r) => (r.ok ? r.json() : null)),
    ]);

    if (exactRes.status === 'fulfilled' && exactRes.value) {
      addRecords(exactRes.value);
    }
    if (searchRes.status === 'fulfilled' && searchRes.value) {
      addRecords(searchRes.value);
    }

    let best = selectBestLrclibMatch(collectedRecords, title, artist, durationSec);
    if (best && (best.syncedLyrics || best.plainLyrics)) {
      const bundle = buildFromLrclib(best);
      if (bundle.syncedLyrics.length > 0 || bundle.lyrics.length > 0) {
        lyricsCache.set(cacheKey, { bundle, expiresAt: Date.now() + 60 * 60 * 1000 });
        return bundle;
      }
    }

    // Pass 2: Title-only LRCLIB search (catches swapped artist/title & soundtracks) + lyrics.ovh fallback
    const [titleOnlyRes, ovhRes] = await Promise.allSettled([
      fetchWithTimeout(
        `https://lrclib.net/api/search?track_name=${encodeURIComponent(cleanTitle)}`,
        { headers: lrclibHeaders },
        3500
      ).then((r) => (r.ok ? r.json() : null)),
      primaryArtist
        ? fetchWithTimeout(
            `https://api.lyrics.ovh/v1/${encodeURIComponent(primaryArtist)}/${encodeURIComponent(cleanTitle)}`,
            { headers: { 'user-agent': USER_AGENT, accept: 'application/json' } },
            3500
          ).then((r) => (r.ok ? r.json() : null))
        : Promise.resolve(null),
    ]);

    if (titleOnlyRes.status === 'fulfilled' && titleOnlyRes.value) {
      addRecords(titleOnlyRes.value);
    }

    best = selectBestLrclibMatch(collectedRecords, title, artist, durationSec);
    if (best && (best.syncedLyrics || best.plainLyrics)) {
      const bundle = buildFromLrclib(best);
      if (bundle.syncedLyrics.length > 0 || bundle.lyrics.length > 0) {
        lyricsCache.set(cacheKey, { bundle, expiresAt: Date.now() + 60 * 60 * 1000 });
        return bundle;
      }
    }

    if (
      ovhRes.status === 'fulfilled' &&
      typeof ovhRes.value?.lyrics === 'string' &&
      ovhRes.value.lyrics.trim().length > 10
    ) {
      const plain = parsePlainLyrics(ovhRes.value.lyrics);
      if (plain.length > 0) {
        const bundle: ResolvedLyricsBundle = {
          syncedLyrics: [],
          lyrics: plain,
          instrumental: false,
          source: 'lyrics.ovh',
        };
        lyricsCache.set(cacheKey, { bundle, expiresAt: Date.now() + 60 * 60 * 1000 });
        return bundle;
      }
    }

    const emptyBundle: ResolvedLyricsBundle = {
      syncedLyrics: [],
      lyrics: [],
      instrumental: collectedRecords.some((r) => Boolean(r.instrumental)),
      source: null,
    };
    lyricsCache.set(cacheKey, { bundle: emptyBundle, expiresAt: Date.now() + 10 * 60 * 1000 });
    return emptyBundle;
  })();

  lyricsInFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    lyricsInFlight.delete(cacheKey);
  }
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/spotify/home', async (_req, res) => {
    try {
      if (homeCache.data && Date.now() < homeCache.expiresAt) {
        return res.json(homeCache.data);
      }

      const [homeResult, arijitResult, diljitResult, shreyaResult, bollywoodResult] =
        await Promise.allSettled([
          queryPathfinder('home', {
            timeZone: 'Asia/Kolkata',
            sp_t: '',
            facet: '',
            sectionItemsLimit: 12,
            includeHomeChapterVideoCards: false,
            homeEndUserIntegration: 'INTEGRATION_WEB_PLAYER',
            includeEpisodeContentRatingsV2: true,
          }),
          runSpotifySearch('Arijit Singh', 8),
          runSpotifySearch('Diljit Dosanjh', 6),
          runSpotifySearch('Shreya Ghoshal', 6),
          runSpotifySearch('Bollywood Hits', 8),
        ]);

      const homeTracks: Track[] = [];
      const homeArtists: Artist[] = [];
      const homeAlbums: Album[] = [];
      const homePlaylists: Playlist[] = [];

      if (homeResult.status === 'fulfilled') {
        const sections =
          homeResult.value?.data?.home?.sectionContainer?.sections?.items || [];
        for (const section of sections) {
          const items = section?.sectionItems?.items || [];
          for (const entry of items) {
            const content = entry?.content;
            const typename = content?.__typename;
            if (typename === 'TrackResponseWrapper') {
              const t = normalizeSpotifyPathfinderTrack(content);
              if (t) homeTracks.push(t);
            } else if (typename === 'ArtistResponseWrapper') {
              const a = normalizeSpotifyPathfinderArtist(content);
              if (a) homeArtists.push(a);
            } else if (typename === 'AlbumResponseWrapper') {
              const alb = normalizeSpotifyPathfinderAlbum(content);
              if (alb) homeAlbums.push(alb);
            } else if (typename === 'PlaylistResponseWrapper') {
              const pl = normalizeSpotifyPathfinderPlaylist(content);
              if (pl) homePlaylists.push(pl);
            }
          }
        }
      }

      const seededTracks: Track[][] = [];
      const seededArtists: Artist[] = [];
      const seededAlbums: Album[][] = [];
      const seededPlaylists: Playlist[] = [];

      for (const settled of [arijitResult, diljitResult, shreyaResult, bollywoodResult]) {
        if (settled.status !== 'fulfilled') continue;
        if (settled.value.tracks.length > 0) seededTracks.push(settled.value.tracks.slice(0, 4));
        if (settled.value.artists[0]) seededArtists.push(settled.value.artists[0]);
        if (settled.value.albums.length > 0) seededAlbums.push(settled.value.albums.slice(0, 3));
        if (settled.value.playlists.length > 0) {
          seededPlaylists.push(...settled.value.playlists.slice(0, 2));
        }
      }

      let combinedTracks = dedupeById(
        interleave([interleave(seededTracks), homeTracks])
      ).slice(0, 12);

      const usedIds = new Set(combinedTracks.map((t) => t.id));
      const freshTracks = dedupeById([
        ...homeTracks.filter((t) => !usedIds.has(t.id)),
        ...(bollywoodResult.status === 'fulfilled'
          ? bollywoodResult.value.tracks.filter((t) => !usedIds.has(t.id))
          : []),
      ]).slice(0, 12);

      const artists = dedupeById(interleave([seededArtists, homeArtists])).slice(0, 12);
      const albums = dedupeById(interleave([interleave(seededAlbums), homeAlbums])).slice(0, 12);
      const playlists = dedupeById(interleave([seededPlaylists, homePlaylists])).slice(0, 12);

      // If Spotify Pathfinder home/search came back sparse, supplement directly from Spotify Embed playlists
      if (combinedTracks.length < 6) {
        const embedIds = ['37i9dQZF1DX0XUsuxWHRQd', '37i9dQZEVXbLZ52XmnySJg'];
        const embedResults = await Promise.allSettled(
          embedIds.map((pid) => fetchSpotifyEmbedEntity('playlist', pid))
        );
        const embedTracks: Track[] = [];
        for (const er of embedResults) {
          if (er.status === 'fulfilled' && er.value) {
            const norm = normalizeSpotifyEmbedEntity(er.value);
            if (norm?.tracks?.length) {
              embedTracks.push(...norm.tracks);
            }
          }
        }
        if (embedTracks.length > 0) {
          combinedTracks = dedupeById([...combinedTracks, ...embedTracks]).slice(0, 12);
        }
      }

      const payload = {
        tracks: combinedTracks,
        freshTracks,
        artists,
        albums,
        playlists,
        source: 'open.spotify.com',
      };

      if (combinedTracks.length > 0 || artists.length > 0) {
        homeCache.data = payload;
        homeCache.expiresAt = Date.now() + 5 * 60 * 1000;
        // Pre-warm top home & fresh tracks in background so Play starts instantaneously
        const homeWarmPayloads: WarmTrackPayload[] = [
          ...combinedTracks.slice(0, 10),
          ...freshTracks.slice(0, 4),
        ].map((t) => ({
          id: t.id,
          title: t.title,
          artist: t.artist,
          duration: t.duration,
          fallbackStreamUrl: t.fallbackStreamUrl,
          type: 'track',
        }));
        void warmTracksWithConcurrency(homeWarmPayloads, 5, 4).catch(() => {});
      }

      return res.json(payload);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to fetch Spotify home catalog',
      });
    }
  });

  app.get('/api/spotify/search', async (req, res) => {
    try {
      const q = String(req.query.q || '').trim();
      const limit = Math.min(Math.max(Number(req.query.limit || 24), 1), 40);
      if (!q) {
        return res.json({
          tracks: [],
          artists: [],
          albums: [],
          playlists: [],
          episodes: [],
          shows: [],
        });
      }

      // If the user pasted a Spotify URL, oEmbed URL, or Spotify URI, resolve it directly
      const parsedLink = parseSpotifyLink(q);
      if (parsedLink) {
        const resolved = await resolveSpotifyLinkEntity(parsedLink);
        if (resolved) {
          const resolvedTracks: Track[] = [];
          const resolvedEpisodes: Track[] = [];
          if (resolved.track) {
            if (parsedLink.type === 'episode') {
              resolvedEpisodes.push(resolved.track);
            } else {
              resolvedTracks.push(resolved.track);
            }
          }
          if (resolved.relatedTracks.length > 0) {
            if (parsedLink.type === 'episode' || parsedLink.type === 'show') {
              resolvedEpisodes.push(...resolved.relatedTracks);
            } else {
              resolvedTracks.push(...resolved.relatedTracks);
            }
          }

          const tracksOut = dedupeById(resolvedTracks).slice(0, limit);
          const episodesOut = dedupeById(resolvedEpisodes).slice(0, limit);
          const artistsOut = resolved.artist && parsedLink.type === 'artist' ? [resolved.artist] : [];
          const showsOut = resolved.artist && parsedLink.type === 'show' ? [resolved.artist] : [];
          const albumsOut = resolved.album ? [resolved.album] : [];
          const playlistsOut = resolved.playlist ? [resolved.playlist] : [];

          const warmItems: WarmTrackPayload[] = [...tracksOut, ...episodesOut]
            .slice(0, 8)
            .map((t) => ({
              id: t.id,
              title: t.title,
              artist: t.artist,
              duration: t.duration,
              fallbackStreamUrl: t.fallbackStreamUrl,
              type: t.quality === 'Spotify Podcast' ? 'episode' : 'track',
            }));
          if (warmItems.length > 0) {
            void warmTracksWithConcurrency(warmItems, 4, 2).catch(() => {});
          }

          return res.json({
            tracks: tracksOut,
            artists: artistsOut,
            albums: albumsOut,
            playlists: playlistsOut,
            episodes: episodesOut,
            shows: showsOut,
            oembed: resolved.oembed,
            source: 'open.spotify.com/oembed',
          });
        }
      }

      const expandedQueries = expandLocalizedSearchQueries(q);
      const bundles = await Promise.all(
        expandedQueries.map((term) => runSpotifySearch(term, limit))
      );

      let tracks = dedupeById(interleave(bundles.map((b) => b.tracks))).slice(0, limit);
      let artists = dedupeById(interleave(bundles.map((b) => b.artists))).slice(0, limit);
      const albums = dedupeById(interleave(bundles.map((b) => b.albums))).slice(0, limit);
      let playlists = dedupeById(interleave(bundles.map((b) => b.playlists))).slice(0, limit);
      const episodes = dedupeById(interleave(bundles.map((b) => b.episodes))).slice(0, limit);
      const shows = dedupeById(interleave(bundles.map((b) => b.shows))).slice(0, limit);

      // If a query returned sparse playlists (common for localized/regional queries), supplement with a playlist-focused search
      const strippedSongSeed = stripCollectionKeywords(q);
      const needsPlaylistSupplement = playlists.length < 4 && !/\bplaylist\b/i.test(q);
      const needsTrackSupplement =
        tracks.length < 6 && strippedSongSeed && strippedSongSeed.toLowerCase() !== q.toLowerCase();

      if (needsPlaylistSupplement || needsTrackSupplement) {
        const [plExtra, trackExtra] = await Promise.all([
          needsPlaylistSupplement
            ? runSpotifySearch(
                isPhonkAliasQuery(q) ? 'phonk playlist' : `${expandedQueries[0]} playlist`,
                12
              ).catch(() => null)
            : Promise.resolve(null),
          needsTrackSupplement
            ? runSpotifySearch(strippedSongSeed, limit).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (plExtra?.playlists?.length) {
          playlists = dedupeById([...playlists, ...plExtra.playlists]).slice(0, limit);
        }
        if (trackExtra?.tracks?.length) {
          tracks = dedupeById([...tracks, ...trackExtra.tracks]).slice(0, limit);
        }
      }

      const isPodcastQuery = isPodcastSearchQuery(q);
      if (isPodcastQuery) {
        if (tracks.length === 0 && episodes.length > 0) {
          tracks = episodes;
        }
        artists = dedupeById([...shows, ...artists]);
      }

      // Proactively warm top search tracks (including #4 through #14) in background
      // while the client renders search results so clicking any song starts immediately.
      const bgWarmItems: WarmTrackPayload[] = [
        ...tracks.slice(0, 14).map((t) => ({
          id: t.id,
          title: t.title,
          artist: t.artist,
          duration: t.duration,
          fallbackStreamUrl: t.fallbackStreamUrl,
          type: t.quality === 'Spotify Podcast' ? 'episode' : 'track',
        })),
        ...(isPodcastQuery
          ? episodes.slice(0, 6).map((ep) => ({
              id: ep.id,
              title: ep.title,
              artist: ep.artist,
              duration: ep.duration,
              fallbackStreamUrl: ep.fallbackStreamUrl,
              type: 'episode',
            }))
          : []),
      ];
      if (bgWarmItems.length > 0) {
        void warmTracksWithConcurrency(bgWarmItems, 6, 4).catch(() => {});
      }

      return res.json({
        tracks,
        artists,
        albums,
        playlists,
        episodes,
        shows,
        source: 'open.spotify.com',
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Spotify search failed',
      });
    }
  });

  app.get('/api/spotify/oembed', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    const parsed = parseSpotifyLink(rawUrl);
    if (!parsed) {
      return res.status(400).json({
        error: 'Please provide a valid Spotify track, album, playlist, artist, episode, or oEmbed URL.',
      });
    }

    try {
      const resolved = await resolveSpotifyLinkEntity(parsed);
      if (!resolved) {
        return res.status(404).json({
          error: 'Could not resolve metadata for that Spotify link.',
        });
      }

      const warmCandidates = [
        ...(resolved.track ? [resolved.track] : []),
        ...resolved.relatedTracks.slice(0, 5),
      ];
      if (warmCandidates.length > 0) {
        void warmTracksWithConcurrency(
          warmCandidates.map((t) => ({
            id: t.id,
            title: t.title,
            artist: t.artist,
            duration: t.duration,
            fallbackStreamUrl: t.fallbackStreamUrl,
            type: t.quality === 'Spotify Podcast' ? 'episode' : 'track',
          })),
          4,
          2
        ).catch(() => {});
      }

      return res.json({
        ...resolved,
        source: 'open.spotify.com/oembed',
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to resolve Spotify oEmbed link',
      });
    }
  });

  app.get('/api/spotify/play', async (req, res) => {
    const startedAt = Date.now();
    const rawUrlParam = String(req.query.url || '').trim();
    const rawIdParam = String(req.query.id || '').trim();
    const input =
      rawUrlParam || (rawIdParam ? `https://open.spotify.com/track/${rawIdParam}` : '');

    const parsed = parseSpotifyLink(input);
    if (!parsed) {
      return res.status(400).json({
        error: 'Please provide a valid open.spotify.com track URL, oEmbed link, or Spotify ID.',
      });
    }

    try {
      const resolved = await resolveSpotifyLinkEntity(parsed);
      if (!resolved) {
        return res.status(404).json({
          error: 'Could not resolve playable audio for that Spotify link.',
        });
      }

      let candidates = Array.isArray(resolved.streamCandidates)
        ? [...resolved.streamCandidates]
        : [];
      if (candidates.length === 0 && resolved.track) {
        const streamBundle = await resolvePlayableStream(
          resolved.track.id,
          resolved.track.title,
          resolved.track.artist,
          resolved.track.fallbackStreamUrl,
          resolved.oembed.type === 'episode' ? 'episode' : 'track',
          resolved.track.duration
        ).catch(() => null);
        if (streamBundle?.candidates?.length) {
          candidates = streamBundle.candidates;
        }
      }

      if (resolved.relatedTracks.length > 0) {
        void warmTracksWithConcurrency(
          resolved.relatedTracks.slice(0, 4).map((t) => ({
            id: t.id,
            title: t.title,
            artist: t.artist,
            duration: t.duration,
            fallbackStreamUrl: t.fallbackStreamUrl,
            type: t.quality === 'Spotify Podcast' ? 'episode' : 'track',
          })),
          4,
          1
        ).catch(() => {});
      }

      return res.json({
        ...resolved,
        streamCandidates: candidates,
        streamUrl: candidates[0] || null,
        fallbackStreamUrl: candidates[1] || null,
        candidates,
        resolvedMs: Date.now() - startedAt,
        source: 'open.spotify.com/track',
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to resolve fast Spotify playback',
      });
    }
  });

  app.get('/api/spotify/artist/:id', async (req, res) => {
    const id = extractSpotifyId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Missing artist ID' });

    try {
      const pf = await queryPathfinder('queryArtistOverview', {
        uri: `spotify:artist:${id}`,
        locale: '',
      });

      const artist = normalizeSpotifyPathfinderArtist(pf?.data?.artistUnion);
      if (artist) {
        if (artist.topTracks.length === 0) {
          const embed = await fetchSpotifyEmbedEntity('artist', id);
          const normEmbed = normalizeSpotifyEmbedEntity(embed);
          if (normEmbed?.tracks.length) {
            artist.topTracks = normEmbed.tracks;
          }
        }
        return res.json({ data: artist, source: 'open.spotify.com' });
      }
    } catch {
      // fall back to Spotify embed endpoint
    }

    const embed =
      (await fetchSpotifyEmbedEntity('artist', id)) ||
      (await fetchSpotifyEmbedEntity('show', id));
    const normEmbed = normalizeSpotifyEmbedEntity(embed);
    if (normEmbed) {
      let tracks = normEmbed.tracks;
      const isPodcastEntity = embed?.type === 'episode' || embed?.type === 'show';
      if (isPodcastEntity) {
        const showName = normEmbed.subtitle || normEmbed.title;
        if (tracks.length === 0) {
          const primaryEpisode: Track = {
            id: normEmbed.id,
            title: normEmbed.title,
            artist: showName,
            album: showName,
            coverUrl: normEmbed.coverUrl,
            fallbackCoverUrl: normEmbed.fallbackCoverUrl,
            streamUrl: `/api/spotify/stream?id=${encodeURIComponent(normEmbed.id)}&title=${encodeURIComponent(normEmbed.title)}&artist=${encodeURIComponent(showName)}&type=episode${normEmbed.previewUrl ? `&preview=${encodeURIComponent(normEmbed.previewUrl)}` : ''}`,
            fallbackStreamUrl: normEmbed.previewUrl,
            quality: 'Spotify Podcast',
            duration: typeof embed?.duration === 'number' ? Math.max(1, Math.round(embed.duration / 1000)) : 600,
          };
          tracks = [primaryEpisode];
        }
        if (tracks.length <= 10 && showName) {
          const searchRes = await runSpotifySearch(showName, 12).catch(() => null);
          const relatedEps = searchRes?.episodes?.length ? searchRes.episodes : [];
          if (relatedEps.length > 0) {
            tracks = dedupeById([...tracks, ...relatedEps]);
          }
        }
      }
      return res.json({
        data: {
          id: normEmbed.id,
          name: isPodcastEntity ? normEmbed.title : normEmbed.subtitle || normEmbed.title,
          avatarUrl: normEmbed.coverUrl,
          fallbackAvatarUrl: normEmbed.fallbackCoverUrl,
          monthlyListeners: isPodcastEntity ? 'Spotify Podcast' : 'Verified Spotify Artist',
          bio: isPodcastEntity
            ? `${normEmbed.title} — Podcast by ${normEmbed.subtitle || 'Spotify'}`
            : normEmbed.subtitle || `${normEmbed.title} on Spotify.`,
          verified: true,
          topTracks: tracks,
          albums: [],
        } satisfies Artist,
        source: 'open.spotify.com/embed',
      });
    }

    return res.status(404).json({ error: 'Artist not found on Spotify' });
  });

  app.get('/api/spotify/album/:id', async (req, res) => {
    const id = extractSpotifyId(req.params.id);
    if (!id) return res.status(400).json({ error: 'Missing album ID' });

    try {
      const pf = await queryPathfinder('getAlbum', {
        uri: `spotify:album:${id}`,
        locale: '',
        offset: 0,
        limit: 50,
      });

      const album = normalizeSpotifyPathfinderAlbum(pf?.data?.albumUnion);
      if (album) {
        return res.json({ data: album, source: 'open.spotify.com' });
      }
    } catch {
      // fall back to Spotify embed endpoint
    }

    const embed = await fetchSpotifyEmbedEntity('album', id);
    const normEmbed = normalizeSpotifyEmbedEntity(embed);
    if (normEmbed) {
      return res.json({
        data: {
          id: normEmbed.id,
          title: normEmbed.title,
          artist: normEmbed.subtitle || 'Spotify Artist',
          coverUrl: normEmbed.coverUrl,
          fallbackCoverUrl: normEmbed.fallbackCoverUrl,
          year: 2024,
          tracks: normEmbed.tracks,
        } satisfies Album,
        source: 'open.spotify.com/embed',
      });
    }

    return res.status(404).json({ error: 'Album not found on Spotify' });
  });

  app.get('/api/spotify/playlist/:id', async (req, res) => {
    const id = extractSpotifyId(req.params.id);
    const fallbackTitle = String(req.query.title || '').trim();
    if (!id) return res.status(400).json({ error: 'Missing playlist ID' });

    let resolvedPlaylist: Playlist | null = null;
    let resolvedSource = 'open.spotify.com';

    try {
      const pf = await queryPathfinder('fetchPlaylist', {
        uri: `spotify:playlist:${id}`,
        offset: 0,
        limit: 50,
        enableWatchFeedEntrypoint: false,
      });

      const playlist = normalizeSpotifyPathfinderPlaylist(pf?.data?.playlistV2);
      if (playlist) {
        resolvedPlaylist = playlist;
      }
    } catch {
      // fall back to Spotify embed endpoint
    }

    if (!resolvedPlaylist || resolvedPlaylist.tracks.length === 0) {
      const embed = await fetchSpotifyEmbedEntity('playlist', id);
      const normEmbed = normalizeSpotifyEmbedEntity(embed);
      if (normEmbed) {
        if (resolvedPlaylist) {
          resolvedPlaylist = {
            ...resolvedPlaylist,
            tracks: normEmbed.tracks.length > 0 ? normEmbed.tracks : resolvedPlaylist.tracks,
          };
        } else {
          resolvedSource = 'open.spotify.com/embed';
          resolvedPlaylist = {
            id: normEmbed.id,
            title: normEmbed.title,
            description: normEmbed.subtitle || 'Spotify Playlist',
            coverUrl: normEmbed.coverUrl,
            fallbackCoverUrl: normEmbed.fallbackCoverUrl,
            owner: 'Spotify',
            followers: `${normEmbed.tracks.length} tracks`,
            tracks: normEmbed.tracks,
            gradient: 'from-[#1e4a38] to-[#121212]',
          };
        }
      }
    }

    const searchTitle = resolvedPlaylist?.title || fallbackTitle;
    if (searchTitle && (!resolvedPlaylist || resolvedPlaylist.tracks.length === 0)) {
      const searchRes = await runSpotifySearch(searchTitle, 16).catch(() => null);
      if (searchRes) {
        const usePodcastItems = isPodcastSearchQuery(searchTitle) && searchRes.episodes.length > 0;
        const supplementalTracks = usePodcastItems
          ? searchRes.episodes
          : searchRes.tracks.length > 0
            ? searchRes.tracks
            : searchRes.episodes;
        if (supplementalTracks.length > 0) {
          if (resolvedPlaylist) {
            resolvedPlaylist = {
              ...resolvedPlaylist,
              tracks: supplementalTracks,
              followers: `${supplementalTracks.length} tracks`,
            };
          } else {
            resolvedSource = 'open.spotify.com/search-fallback';
            resolvedPlaylist = {
              id,
              title: searchTitle,
              description: `Curated mix for ${searchTitle}`,
              coverUrl: supplementalTracks[0].coverUrl,
              fallbackCoverUrl: supplementalTracks[0].fallbackCoverUrl,
              owner: 'Spotify',
              followers: `${supplementalTracks.length} tracks`,
              tracks: supplementalTracks,
              gradient: 'from-[#1e4a38] to-[#121212]',
            };
          }
        }
      }
    }

    if (resolvedPlaylist) {
      return res.json({ data: resolvedPlaylist, source: resolvedSource });
    }

    return res.status(404).json({ error: 'Playlist not found on Spotify' });
  });

  app.get('/api/spotify/track/:id', async (req, res) => {
    const id = extractSpotifyId(req.params.id);
    const requestedType = req.query.type === 'episode' ? 'episode' : 'track';
    if (!id) return res.status(400).json({ error: 'Missing track ID' });

    try {
      if (requestedType === 'episode') {
        const epEmbed = await fetchSpotifyEmbedEntity('episode', id);
        const normEp = epEmbed ? normalizeSpotifyEmbedEntity(epEmbed) : null;
        if (normEp) {
          return res.json({
            data: {
              id: normEp.id,
              title: normEp.title,
              artist: normEp.subtitle || 'Spotify Podcast',
              album: normEp.subtitle || normEp.title,
              coverUrl: normEp.coverUrl,
              fallbackCoverUrl: normEp.fallbackCoverUrl,
              streamUrl: `/api/spotify/stream?id=${encodeURIComponent(normEp.id)}&title=${encodeURIComponent(normEp.title)}&artist=${encodeURIComponent(normEp.subtitle || 'Spotify Podcast')}&type=episode`,
              fallbackStreamUrl: normEp.previewUrl,
              quality: 'Spotify Podcast',
              duration:
                typeof epEmbed?.duration === 'number'
                  ? Math.max(1, Math.round(epEmbed.duration / 1000))
                  : 600,
            } satisfies Track,
            source: 'open.spotify.com/embed-episode',
          });
        }
      }

      const [pfResult, embedResult] = await Promise.allSettled([
        queryPathfinder('getTrack', { uri: `spotify:track:${id}` }),
        fetchSpotifyEmbedEntity('track', id),
      ]);

      const embedData = embedResult.status === 'fulfilled' ? embedResult.value : null;
      const previewUrl =
        typeof embedData?.audioPreview?.url === 'string'
          ? embedData.audioPreview.url
          : undefined;

      if (pfResult.status === 'fulfilled' && pfResult.value?.data?.trackUnion) {
        const normEmbed = embedData ? normalizeSpotifyEmbedEntity(embedData) : null;
        const norm = normalizeSpotifyPathfinderTrack(pfResult.value.data.trackUnion, {
          previewUrl,
          coverUrl: normEmbed?.coverUrl,
          fallbackCoverUrl: normEmbed?.fallbackCoverUrl,
        });
        if (norm) {
          if (norm.artist === 'Spotify Artist' && normEmbed?.subtitle) {
            norm.artist = normEmbed.subtitle;
          }
          return res.json({ data: norm, source: 'open.spotify.com' });
        }
      }

      if (embedData) {
        const normEmbed = normalizeSpotifyEmbedEntity(embedData);
        if (normEmbed) {
          const isEpisode = normEmbed.type === 'episode';
          return res.json({
            data: {
              id: normEmbed.id,
              title: normEmbed.title,
              artist: normEmbed.subtitle || (isEpisode ? 'Spotify Podcast' : 'Spotify Artist'),
              album: normEmbed.title,
              coverUrl: normEmbed.coverUrl,
              fallbackCoverUrl: normEmbed.fallbackCoverUrl,
              streamUrl: `/api/spotify/stream?id=${encodeURIComponent(normEmbed.id)}&title=${encodeURIComponent(normEmbed.title)}&artist=${encodeURIComponent(normEmbed.subtitle)}${isEpisode ? '&type=episode' : ''}`,
              fallbackStreamUrl: normEmbed.previewUrl,
              quality: isEpisode ? 'Spotify Podcast' : 'Spotify Audio',
              duration:
                typeof embedData.duration === 'number'
                  ? Math.round(embedData.duration / 1000)
                  : 200,
            } satisfies Track,
            source: 'open.spotify.com/embed',
          });
        }
      }

      const epEmbedFallback = await fetchSpotifyEmbedEntity('episode', id);
      const normEpFallback = epEmbedFallback ? normalizeSpotifyEmbedEntity(epEmbedFallback) : null;
      if (normEpFallback) {
        return res.json({
          data: {
            id: normEpFallback.id,
            title: normEpFallback.title,
            artist: normEpFallback.subtitle || 'Spotify Podcast',
            album: normEpFallback.subtitle || normEpFallback.title,
            coverUrl: normEpFallback.coverUrl,
            fallbackCoverUrl: normEpFallback.fallbackCoverUrl,
            streamUrl: `/api/spotify/stream?id=${encodeURIComponent(normEpFallback.id)}&title=${encodeURIComponent(normEpFallback.title)}&artist=${encodeURIComponent(normEpFallback.subtitle || 'Spotify Podcast')}&type=episode`,
            fallbackStreamUrl: normEpFallback.previewUrl,
            quality: 'Spotify Podcast',
            duration:
              typeof epEmbedFallback?.duration === 'number'
                ? Math.max(1, Math.round(epEmbedFallback.duration / 1000))
                : 600,
          } satisfies Track,
          source: 'open.spotify.com/embed-episode',
        });
      }

      const oembedFallback = parseSpotifyLink(`spotify:track:${id}`);
      if (oembedFallback) {
        const meta = await fetchSpotifyOembedMetadata(oembedFallback);
        if (meta) {
          return res.json({
            data: {
              id,
              title: meta.title,
              artist: 'Spotify Artist',
              album: meta.title,
              coverUrl: meta.thumbnailUrl,
              fallbackCoverUrl: meta.thumbnailUrl,
              streamUrl: `/api/spotify/stream?id=${encodeURIComponent(id)}&title=${encodeURIComponent(meta.title)}`,
              quality: 'Spotify Audio',
              duration: 200,
            } satisfies Track,
            source: 'open.spotify.com/oembed',
          });
        }
      }

      return res.json({ data: null });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to fetch track',
      });
    }
  });

  app.get('/api/spotify/track/:id/related', async (req, res) => {
    const id = extractSpotifyId(req.params.id);
    if (!id) return res.json({ data: [] });

    try {
      const pfTrack = await queryPathfinder('getTrack', { uri: `spotify:track:${id}` });
      const trackNode = pfTrack?.data?.trackUnion;
      const artistUri =
        trackNode?.firstArtist?.items?.[0]?.uri ||
        trackNode?.otherArtists?.items?.[0]?.uri;
      const artistId = extractSpotifyId(artistUri);

      if (artistId) {
        const artistOverview = await queryPathfinder('queryArtistOverview', {
          uri: `spotify:artist:${artistId}`,
          locale: '',
        });
        const normArtist = normalizeSpotifyPathfinderArtist(
          artistOverview?.data?.artistUnion
        );
        if (normArtist?.topTracks.length) {
          return res.json({
            data: normArtist.topTracks.filter((t) => t.id !== id),
            source: 'open.spotify.com',
          });
        }
      }

      if (trackNode?.name) {
        const search = await runSpotifySearch(trackNode.name, 12);
        return res.json({
          data: search.tracks.filter((t) => t.id !== id),
          source: 'open.spotify.com',
        });
      }

      const epEmbed = await fetchSpotifyEmbedEntity('episode', id);
      const epShowTitle = decodeHtmlEntities(epEmbed?.subtitle || epEmbed?.name || '');
      if (epShowTitle) {
        const search = await runSpotifySearch(epShowTitle, 12);
        const episodes = (search.episodes.length > 0 ? search.episodes : search.tracks).filter(
          (t) => t.id !== id
        );
        return res.json({
          data: episodes,
          source: 'open.spotify.com/episode-related',
        });
      }

      return res.json({ data: [] });
    } catch {
      return res.json({ data: [] });
    }
  });

  app.get('/api/spotify/stream/sc', async (req, res) => {
    const scId = String(req.query.scId || '').replace(/[^0-9]/g, '');
    if (!scId) {
      return res.status(400).json({ error: 'Missing SoundCloud track ID' });
    }

    // Dedicated warm-up request: stitch full audio into RAM in background without
    // writing any partial byte response into the browser HTTP cache.
    if (req.query.warm === '1') {
      if (!scBufferCache.has(scId)) {
        void resolveSoundCloudAudioBuffer(scId).catch(() => {});
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.status(204).end();
    }

    try {
      // 1. Instant hit if full buffer is already cached in RAM (~2ms)
      const cached = scBufferCache.get(scId);
      if (cached) {
        scBufferCache.delete(scId);
        scBufferCache.set(scId, cached);
        return serveBufferWithRange(req, res, cached.buffer, cached.contentType);
      }

      const target = await resolveSoundCloudStreamTarget(scId);
      if (!target) {
        return res.status(404).json({ error: 'SoundCloud stream unavailable' });
      }

      // 2. Direct streaming for progressive SoundCloud streams (instant TTFT + native Range seek)
      if (target.kind === 'progressive') {
        const headers: Record<string, string> = {
          'user-agent': USER_AGENT,
          accept: 'audio/*,application/octet-stream,*/*;q=0.8',
        };
        if (typeof req.headers.range === 'string' && req.headers.range) {
          headers.range = req.headers.range;
        }
        const upstream = await fetchWithTimeout(target.url, { headers }, 18000);
        if (!upstream.ok || !upstream.body) {
          scResolvedTargetCache.delete(scId);
          return res.status(upstream.status >= 400 ? upstream.status : 502).json({
            error: 'SoundCloud progressive stream unavailable',
          });
        }

        res.status(upstream.status);
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
        res.setHeader('Content-Type', upstream.headers.get('content-type') || target.contentType);
        res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
        res.setHeader('Vary', 'Range');
        const contentLength = upstream.headers.get('content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);
        res.setHeader('Cache-Control', 'public, max-age=3600');

        const nodeStream = Readable.fromWeb(
          upstream.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
        );
        req.on('close', () => {
          nodeStream.destroy();
        });
        nodeStream.on('error', () => {
          if (!res.headersSent) res.status(502).end();
          else res.end();
        });
        return nodeStream.pipe(res);
      }

      // 3. HLS stream: for fragmented MP4 (audio/mp4) or range seeks, ALWAYS assemble the complete
      //    verified track in RAM (~400-700ms with 16 parallel workers) and serve via serveBufferWithRange
      //    (206 Partial Content + exact Content-Length) so browsers never lock duration to 10s-29s or cut off halfway.
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
      const session = getOrStartSoundCloudHlsSession(scId, target.partUrls, target.contentType);

      if (!shouldStreamHlsIncrementally(rangeHeader, session.contentType)) {
        const resolved = await session.fullBufferPromise;
        if (!resolved) {
          return res.status(404).json({ error: 'SoundCloud stream unavailable' });
        }
        return serveBufferWithRange(req, res, resolved.buffer, resolved.contentType);
      }

      const boundedEnd = getBoundedRangeEndFromZero(rangeHeader);
      const maxBytesToSend = boundedEnd !== null ? boundedEnd + 1 : null;

      let clientClosed = false;
      let headersWritten = false;
      let nextSegIdx = 0;
      let bytesSent = 0;

      const waitForUpdate = () =>
        new Promise<void>((resolve) => {
          const onUpdate = () => {
            session.listeners.delete(onUpdate);
            req.off('close', onClose);
            resolve();
          };
          const onClose = () => {
            clientClosed = true;
            session.listeners.delete(onUpdate);
            resolve();
          };
          session.listeners.add(onUpdate);
          req.once('close', onClose);
        });

      req.on('close', () => {
        clientClosed = true;
      });

      while (!clientClosed && nextSegIdx < session.totalParts) {
        const seg = session.chunks[nextSegIdx];
        if (!seg) {
          if (session.failed) {
            if (!headersWritten) {
              return res.status(502).json({ error: 'SoundCloud segment fetch failed' });
            }
            return res.end();
          }
          await waitForUpdate();
          continue;
        }

        if (!headersWritten) {
          headersWritten = true;
          res.status(200);
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Content-Type', session.contentType);
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }

        const { chunk, reachedLimit } = sliceSegmentForByteLimit(seg, bytesSent, maxBytesToSend);
        if (chunk.byteLength > 0) {
          bytesSent += chunk.byteLength;
          if (!res.write(chunk)) {
            await new Promise<void>((resolve) => {
              const onDrain = () => {
                req.off('close', onDrainClose);
                resolve();
              };
              const onDrainClose = () => {
                clientClosed = true;
                res.off('drain', onDrain);
                resolve();
              };
              res.once('drain', onDrain);
              req.once('close', onDrainClose);
            });
          }
        }
        nextSegIdx += 1;

        if (reachedLimit) {
          break;
        }
      }

      if (!headersWritten && !clientClosed) {
        return res.status(404).json({ error: 'SoundCloud stream unavailable' });
      }
      if (!clientClosed) {
        res.end();
      }
      return;
    } catch {
      if (!res.headersSent) {
        return res.status(502).json({ error: 'Unable to stream SoundCloud audio' });
      }
      return res.end();
    }
  });

  app.get('/api/spotify/stream/gd', async (req, res) => {
    const sourceRaw = String(req.query.source || '').trim().toLowerCase();
    const trackId = String(req.query.id || '').trim();
    const durRaw = Number(req.query.dur || 0);
    const expectedDurSec =
      Number.isFinite(durRaw) && durRaw > 0 ? Math.round(durRaw) : undefined;

    if (!isAllowedGdSource(sourceRaw) || !trackId || trackId.length > 160) {
      return res.status(400).json({ error: 'Invalid GD Studio stream parameters' });
    }

    if (req.query.warm === '1') {
      void resolveGdStudioStreamUrl(sourceRaw, trackId, expectedDurSec).catch(() => {});
      res.setHeader('Cache-Control', 'no-store');
      return res.status(204).end();
    }

    try {
      let resolved = await resolveGdStudioStreamUrl(sourceRaw, trackId, expectedDurSec, false);
      if (!resolved) {
        return res.status(404).json({ error: 'Full-length stream unavailable for track' });
      }

      const buildHeaders = (): Record<string, string> => {
        const h: Record<string, string> = {
          'user-agent': USER_AGENT,
          accept: 'audio/*,application/octet-stream,*/*;q=0.8',
        };
        if (typeof req.headers.range === 'string' && req.headers.range) {
          h.range = req.headers.range;
        }
        return h;
      };

      let upstream = await fetchWithTimeout(resolved.url, { headers: buildHeaders() }, 20000);
      if ((!upstream.ok || !upstream.body) && (upstream.status === 403 || upstream.status === 404 || upstream.status === 410)) {
        // Signed CDN link may have expired; refresh once
        resolved = await resolveGdStudioStreamUrl(sourceRaw, trackId, expectedDurSec, true);
        if (!resolved) {
          return res.status(404).json({ error: 'Full-length stream unavailable for track' });
        }
        upstream = await fetchWithTimeout(resolved.url, { headers: buildHeaders() }, 20000);
      }

      if (!upstream.ok || !upstream.body) {
        return res.status(upstream.status >= 400 ? upstream.status : 502).json({
          error: 'Upstream 320kbps audio stream unavailable',
        });
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      if (
        contentType.includes('text/html') ||
        contentType.includes('application/json') ||
        contentType.startsWith('video/')
      ) {
        return res.status(415).json({ error: 'Unsupported non-audio content type' });
      }

      res.status(upstream.status);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Vary', 'Range');
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Cache-Control', 'public, max-age=1800');

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
      );
      req.on('close', () => {
        nodeStream.destroy();
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      return nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        return res.status(502).json({ error: 'Unable to stream 320kbps audio' });
      }
      return res.end();
    }
  });

  app.get('/api/spotify/stream/proxy', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!isAllowedExternalAudioUrl(rawUrl)) {
      return res.status(400).json({ error: 'Invalid or disallowed stream URL' });
    }
    try {
      const headers: Record<string, string> = {
        'user-agent': USER_AGENT,
        accept: 'audio/*,application/octet-stream,*/*;q=0.8',
      };
      if (typeof req.headers.range === 'string' && req.headers.range) {
        headers.range = req.headers.range;
      }
      const upstream = await fetchWithTimeout(rawUrl, { headers }, 20000);
      if (!upstream.ok || !upstream.body) {
        return res.status(upstream.status >= 400 ? upstream.status : 502).json({
          error: 'Upstream audio stream unavailable',
        });
      }
      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      if (
        contentType.includes('text/html') ||
        contentType.includes('application/json') ||
        contentType.startsWith('video/')
      ) {
        return res.status(415).json({ error: 'Unsupported non-audio content type' });
      }

      res.status(upstream.status);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
      res.setHeader('Vary', 'Range');
      const contentLength = upstream.headers.get('content-length');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      res.setHeader('Cache-Control', 'public, max-age=3600');

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>
      );
      req.on('close', () => {
        nodeStream.destroy();
      });
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      return nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        return res.status(502).json({ error: 'Audio stream proxy failed' });
      }
      return res.end();
    }
  });

  app.get('/api/spotify/lyrics', async (req, res) => {
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    const album = String(req.query.album || '').trim() || undefined;
    const durationRaw = Number(req.query.duration || 0);
    const durationSec =
      Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : undefined;

    if (!title) {
      return res.status(400).json({
        syncedLyrics: [],
        lyrics: [],
        instrumental: false,
        source: null,
        error: 'Missing track title',
      });
    }

    try {
      const bundle = await resolveTrackLyrics(title, artist, album, durationSec);
      return res.json(bundle);
    } catch {
      return res.status(500).json({
        syncedLyrics: [],
        lyrics: [],
        instrumental: false,
        source: null,
        error: 'Failed to fetch lyrics',
      });
    }
  });

  app.get('/api/spotify/stream/url', async (req, res) => {
    const id = extractSpotifyId(String(req.query.id || ''));
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    const preview = String(req.query.preview || '').trim() || undefined;
    const durationRaw = Number(req.query.duration || 0);
    const targetDurationSec =
      Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : undefined;
    const mediaType: 'track' | 'episode' =
      req.query.type === 'episode' ? 'episode' : 'track';
    const forceRefresh = req.query.nocache === '1' || req.query.nocache === 'true';

    try {
      const bundle = await resolvePlayableStream(
        id,
        title,
        artist,
        preview,
        mediaType,
        targetDurationSec,
        forceRefresh
      );
      if (bundle.streamUrl) {
        return res.json({
          streamUrl: bundle.streamUrl,
          fallbackStreamUrl: bundle.fallbackStreamUrl || null,
          candidates: bundle.candidates,
        });
      }
      return res.status(404).json({
        streamUrl: null,
        fallbackStreamUrl: null,
        candidates: [],
        error: 'No audio stream available',
      });
    } catch {
      return res.status(500).json({
        streamUrl: null,
        fallbackStreamUrl: null,
        candidates: [],
        error: 'Unable to resolve stream',
      });
    }
  });

  app.post('/api/spotify/stream/warm', async (req, res) => {
    const items: WarmTrackPayload[] = Array.isArray(req.body?.tracks)
      ? req.body.tracks.slice(0, 16)
      : [];
    if (items.length === 0) {
      return res.json({ warmed: 0, streams: {} });
    }

    const streams: Record<string, string[]> = {};
    let nextIdx = 0;
    let scPreWarmed = 0;

    const worker = async () => {
      while (nextIdx < items.length) {
        const idx = nextIdx++;
        const t = items[idx];
        const rawId = String(t?.id || '').trim();
        const id = extractSpotifyId(rawId);
        if (!id && !t?.title) continue;
        try {
          const bundle = await resolvePlayableStream(
            id,
            String(t?.title || ''),
            String(t?.artist || ''),
            typeof t?.fallbackStreamUrl === 'string' ? t.fallbackStreamUrl : undefined,
            t?.type === 'episode' ? 'episode' : 'track',
            typeof t?.duration === 'number' && Number.isFinite(t.duration) && t.duration > 0
              ? Math.round(t.duration)
              : undefined
          );
          if (bundle.candidates.length > 0 && rawId) {
            streams[rawId] = bundle.candidates;
            const topUrl = bundle.candidates[0];
            if (scPreWarmed < 4 && topUrl.startsWith('/api/spotify/stream/sc?scId=')) {
              const scId = topUrl.split('scId=')[1]?.replace(/[^0-9]/g, '') || '';
              if (scId) {
                scPreWarmed += 1;
                void resolveSoundCloudAudioBuffer(scId).catch(() => {});
              }
            } else if (scPreWarmed < 4 && topUrl.startsWith('/api/spotify/stream/gd?')) {
              scPreWarmed += 1;
              void warmGdStreamUrlFromPath(topUrl);
            }
          }
        } catch {
          // ignore individual warm failure
        }
      }
    };

    const workerCount = Math.min(6, items.length);
    const allWork = Promise.all(Array.from({ length: workerCount }, () => worker()));

    // Wait up to 2.8s so fast results immediately hydrate the client's candidate cache;
    // any remaining work continues seamlessly in the background into server cache.
    await Promise.race([
      allWork,
      new Promise<void>((resolve) => setTimeout(resolve, 2800)),
    ]);

    return res.json({ warmed: items.length, streams });
  });

  app.get('/api/spotify/stream', async (req, res) => {
    const id = extractSpotifyId(String(req.query.id || ''));
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    const preview = String(req.query.preview || '').trim() || undefined;
    const durationRaw = Number(req.query.duration || 0);
    const targetDurationSec =
      Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : undefined;
    const mediaType: 'track' | 'episode' =
      req.query.type === 'episode' ? 'episode' : 'track';

    try {
      const { streamUrl } = await resolvePlayableStream(
        id,
        title,
        artist,
        preview,
        mediaType,
        targetDurationSec
      );
      if (streamUrl && (/^https?:\/\//i.test(streamUrl) || streamUrl.startsWith('/api/spotify/'))) {
        res.setHeader('Access-Control-Allow-Origin', '*');
        return res.redirect(302, streamUrl);
      }
      return res.status(404).json({ error: 'No audio stream available' });
    } catch {
      return res.status(404).json({ error: 'Unable to resolve stream' });
    }
  });

  app.get('/api/spotify/stream/download', async (req, res) => {
    const id = extractSpotifyId(String(req.query.id || ''));
    const title = String(req.query.title || '').trim();
    const artist = String(req.query.artist || '').trim();
    const preview = String(req.query.preview || '').trim() || undefined;
    const directUrl = String(req.query.directUrl || '').trim();
    const durationRaw = Number(req.query.duration || 0);
    const targetDurationSec =
      Number.isFinite(durationRaw) && durationRaw > 0 ? Math.round(durationRaw) : undefined;
    const mediaType: 'track' | 'episode' =
      req.query.type === 'episode' ? 'episode' : 'track';

    try {
      const bundle = await resolvePlayableStream(
        id,
        title,
        artist,
        preview,
        mediaType,
        targetDurationSec
      );
      const tryUrls = dedupePlayableUrls([
        directUrl && (/^https:\/\//i.test(directUrl) || directUrl.startsWith('/api/spotify/stream/'))
          ? directUrl
          : null,
        bundle.streamUrl,
        bundle.fallbackStreamUrl,
        ...bundle.candidates,
      ]);

      for (const candidateUrl of tryUrls) {
        try {
          if (candidateUrl.startsWith('/api/spotify/stream/sc')) {
            const parsed = new URL(candidateUrl, 'http://localhost');
            const scId = (parsed.searchParams.get('scId') || '').replace(/[^0-9]/g, '');
            if (!scId) continue;
            const resolved = await resolveSoundCloudAudioBuffer(scId);
            if (!resolved || resolved.buffer.byteLength < 1024) continue;
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Content-Type', resolved.contentType);
            res.setHeader('Content-Length', String(resolved.buffer.byteLength));
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.send(resolved.buffer);
          }

          let fetchTargetUrl = candidateUrl;
          if (candidateUrl.startsWith('/api/spotify/stream/gd')) {
            const gdResolved = await warmGdStreamUrlFromPath(candidateUrl);
            if (!gdResolved || !isSafeGdUpstreamAudioUrl(gdResolved.url)) continue;
            fetchTargetUrl = gdResolved.url;
          } else if (candidateUrl.startsWith('/api/spotify/stream/proxy')) {
            const parsed = new URL(candidateUrl, 'http://localhost');
            const innerUrl = parsed.searchParams.get('url') || '';
            if (!isAllowedExternalAudioUrl(innerUrl)) continue;
            fetchTargetUrl = innerUrl;
          } else if (!/^https?:\/\//i.test(candidateUrl)) {
            continue;
          }

          const upstream = await fetchWithTimeout(
            fetchTargetUrl,
            {
              headers: {
                'user-agent': USER_AGENT,
                accept: 'audio/*,application/octet-stream,*/*;q=0.8',
              },
            },
            25000
          );
          if (!upstream.ok) continue;

          const contentType = upstream.headers.get('content-type') || 'audio/mp4';
          if (
            contentType.includes('text/html') ||
            contentType.includes('application/json') ||
            contentType.startsWith('video/')
          ) {
            continue;
          }

          const arrayBuf = await upstream.arrayBuffer();
          if (arrayBuf.byteLength < 1024) continue;

          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Content-Type', contentType);
          res.setHeader('Content-Length', String(arrayBuf.byteLength));
          res.setHeader('Cache-Control', 'public, max-age=86400');
          return res.send(Buffer.from(arrayBuf));
        } catch {
          // try next candidate URL
        }
      }

      return res.status(404).json({ error: 'No downloadable audio stream available' });
    } catch {
      return res.status(500).json({ error: 'Unable to download track stream' });
    }
  });

  app.get('/api/spotify/cover/proxy', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!/^https:\/\//i.test(rawUrl)) {
      return res.status(400).json({ error: 'Invalid cover URL' });
    }
    try {
      const parsed = new URL(rawUrl);
      const allowedHost =
        /(scdn\.co|spotifycdn\.com|saavncdn\.com|mzstatic\.com|headphonix2\.vercel\.app)$/i.test(
          parsed.hostname
        );
      if (!allowedHost) {
        return res.status(403).json({ error: 'Host not permitted for cover proxy' });
      }
      const upstream = await fetchWithTimeout(rawUrl, {}, 8000);
      if (!upstream.ok) {
        return res.status(404).json({ error: 'Cover fetch failed' });
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        return res.status(400).json({ error: 'Not an image' });
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=604800');
      return res.send(buf);
    } catch {
      return res.status(404).json({ error: 'Unable to fetch cover' });
    }
  });

  app.get('/api/spotify/podcasts', async (_req, res) => {
    try {
      if (podcastCache.data && Date.now() < podcastCache.expiresAt) {
        return res.json(podcastCache.data);
      }

      const queries = [
        'Andrew Huberman podcast',
        'Sadhguru speech podcast',
        'Bhagavad Gita Hindi',
        'Raj Shamani podcast',
      ];
      const settled = await Promise.allSettled(
        queries.map((q) => runSpotifySearch(q, 8))
      );

      const episodeBuckets: Track[][] = [];
      const showBuckets: Artist[][] = [];
      const playlistBuckets: Playlist[][] = [];

      for (const s of settled) {
        if (s.status !== 'fulfilled') continue;
        if (s.value.episodes.length > 0) episodeBuckets.push(s.value.episodes.slice(0, 5));
        if (s.value.shows.length > 0) showBuckets.push(s.value.shows.slice(0, 3));
        if (s.value.playlists.length > 0) {
          playlistBuckets.push(
            s.value.playlists
              .slice(0, 3)
              .map((pl) => ({ ...pl, isPodcast: true }))
          );
        }
      }

      const catalog: PodcastCatalog = {
        episodes: dedupeById(interleave(episodeBuckets)).slice(0, 18),
        shows: dedupeById(interleave(showBuckets)).slice(0, 12),
        playlists: dedupeById(interleave(playlistBuckets)).slice(0, 12),
      };

      if (catalog.episodes.length > 0 || catalog.shows.length > 0) {
        podcastCache.data = catalog;
        podcastCache.expiresAt = Date.now() + 10 * 60 * 1000;
        void Promise.allSettled(
          catalog.episodes.slice(0, 6).map((ep) =>
            resolvePlayableStream(
              ep.id,
              ep.title,
              ep.artist,
              ep.fallbackStreamUrl,
              'episode',
              ep.duration
            )
          )
        );
      }

      return res.json(catalog);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to fetch Spotify podcasts',
        episodes: [],
        shows: [],
        playlists: [],
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        return next();
      }
      return res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
    // Pre-warm Spotify session token & SoundCloud client ID on startup so first query is immediate
    void obtainSpotifySession(false).catch(() => {});
    void getSoundCloudClientId(false).catch(() => {});
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

export { SPOTIFY_FALLBACK_COVER_SVG };
