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
  scoreAudioCandidate,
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
async function fetchSpotifyEmbedEntity(type: string, id: string): Promise<any | null> {
  try {
    const res = await fetchWithTimeout(
      `https://open.spotify.com/embed/${encodeURIComponent(type)}/${encodeURIComponent(id)}`,
      { headers: { 'user-agent': USER_AGENT } },
      7000
    );
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!match?.[1]) return null;
    const parsed = JSON.parse(match[1]);
    return parsed?.props?.pageProps?.state?.data?.entity || null;
  } catch {
    return null;
  }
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
      const artistNames = (item.artists?.primary || []).map((a) => a.name || '').filter(Boolean).join(', ') || 'Unknown Artist';
      tracks.push({
        id: String(item.id),
        title: String(item.name),
        artist: artistNames,
        artistId: item.artists?.primary?.[0]?.id,
        album: item.album?.name || String(item.name),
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
const MAX_SC_BUFFER_ENTRIES = 8;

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
  limit = 6,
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
  const res = await fetchWithTimeout(url, { headers: { 'user-agent': USER_AGENT } }, 3200);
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
    const transcodings = (item.media?.transcodings || []).filter(
      (t) =>
        t?.url &&
        !t.snipped &&
        (t.format?.protocol === 'progressive' || t.format?.protocol === 'hls')
    );
    if (transcodings.length === 0) continue;
    const scId = String(item.id);
    if (scMetaCache.size > 250) {
      const oldestKey = scMetaCache.keys().next().value;
      if (oldestKey) scMetaCache.delete(oldestKey);
    }
    scMetaCache.set(scId, {
      transcodings,
      durationSec,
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

async function resolveSoundCloudAudioBuffer(
  scId: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const cached = scBufferCache.get(scId);
  if (cached) {
    scBufferCache.delete(scId);
    scBufferCache.set(scId, cached);
    return { buffer: cached.buffer, contentType: cached.contentType };
  }

  const inFlight = scBufferInFlight.get(scId);
  if (inFlight) return inFlight;

  const promise = (async (): Promise<{ buffer: Buffer; contentType: string } | null> => {
    try {
      let clientId = await getSoundCloudClientId(false);
      let meta = scMetaCache.get(scId);
      if (!meta || Date.now() >= meta.expiresAt) {
        const trackRes = await fetchWithTimeout(
          `https://api-v2.soundcloud.com/tracks/${encodeURIComponent(
            scId
          )}?client_id=${encodeURIComponent(clientId)}`,
          { headers: { 'user-agent': USER_AGENT } },
          4500
        );
        if (trackRes.status === 401 || trackRes.status === 403) {
          clientId = await getSoundCloudClientId(true);
        }
        if (trackRes.ok) {
          const trackJson = (await trackRes.json()) as {
            duration?: number;
            media?: { transcodings?: SoundCloudTranscoding[] };
          };
          const transcodings = (trackJson.media?.transcodings || []).filter(
            (t) =>
              t?.url &&
              !t.snipped &&
              (t.format?.protocol === 'progressive' || t.format?.protocol === 'hls')
          );
          if (transcodings.length > 0) {
            meta = {
              transcodings,
              durationSec:
                typeof trackJson.duration === 'number' ? Math.round(trackJson.duration / 1000) : 0,
              expiresAt: Date.now() + 2 * 60 * 60 * 1000,
            };
            scMetaCache.set(scId, meta);
          }
        }
      }
      if (!meta || meta.transcodings.length === 0) return null;

      const sortedTranscodings = [...meta.transcodings].sort((a, b) => {
        const rank = (t: SoundCloudTranscoding) => {
          if (t.format?.protocol === 'progressive' && t.format?.mime_type?.includes('mpeg')) return 5;
          if (t.format?.protocol === 'progressive') return 4;
          if (t.preset?.includes('aac_160k') || t.format?.mime_type?.includes('mp4')) return 3;
          if (t.format?.protocol === 'hls' && t.format?.mime_type?.includes('mpeg')) return 2;
          return 1;
        };
        return rank(b) - rank(a);
      });

      for (const transcoding of sortedTranscodings) {
        try {
          const sep = transcoding.url.includes('?') ? '&' : '?';
          let streamLinkRes = await fetchWithTimeout(
            `${transcoding.url}${sep}client_id=${encodeURIComponent(clientId)}`,
            { headers: { 'user-agent': USER_AGENT } },
            4500
          );
          if (streamLinkRes.status === 401 || streamLinkRes.status === 403) {
            clientId = await getSoundCloudClientId(true);
            streamLinkRes = await fetchWithTimeout(
              `${transcoding.url}${sep}client_id=${encodeURIComponent(clientId)}`,
              { headers: { 'user-agent': USER_AGENT } },
              4500
            );
          }
          if (!streamLinkRes.ok) continue;
          const linkJson = (await streamLinkRes.json()) as { url?: string };
          if (!linkJson?.url) continue;

          if (transcoding.format?.protocol === 'progressive') {
            const audioRes = await fetchWithTimeout(
              linkJson.url,
              { headers: { 'user-agent': USER_AGENT } },
              18000
            );
            if (!audioRes.ok) continue;
            const buffer = Buffer.from(await audioRes.arrayBuffer());
            if (buffer.byteLength < 8192) continue;
            const contentType =
              audioRes.headers.get('content-type') ||
              (transcoding.format?.mime_type?.includes('mp4') ? 'audio/mp4' : 'audio/mpeg');
            if (scBufferCache.size >= MAX_SC_BUFFER_ENTRIES) {
              const oldestKey = scBufferCache.keys().next().value;
              if (oldestKey) scBufferCache.delete(oldestKey);
            }
            scBufferCache.set(scId, { buffer, contentType, createdAt: Date.now() });
            return { buffer, contentType };
          }

          const m3u8Res = await fetchWithTimeout(
            linkJson.url,
            { headers: { 'user-agent': USER_AGENT } },
            5000
          );
          if (!m3u8Res.ok) continue;
          const playlistText = await m3u8Res.text();
          const partUrls: string[] = [];
          const initMatch = playlistText.match(/#EXT-X-MAP:URI="([^"]+)"/);
          if (initMatch?.[1]) {
            partUrls.push(new URL(initMatch[1], linkJson.url).toString());
          }
          for (const rawLine of playlistText.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line || line.startsWith('#')) continue;
            partUrls.push(new URL(line, linkJson.url).toString());
          }
          if (partUrls.length === 0) continue;

          const chunkBuffers = await fetchWithBoundedConcurrency(partUrls, 8, async (segUrl) => {
            const segRes = await fetchWithTimeout(
              segUrl,
              { headers: { 'user-agent': USER_AGENT } },
              10000
            );
            if (!segRes.ok) {
              throw new Error(`Segment fetch failed (${segRes.status})`);
            }
            return Buffer.from(await segRes.arrayBuffer());
          });

          const buffer = Buffer.concat(chunkBuffers);
          if (buffer.byteLength < 8192) continue;
          const contentType =
            initMatch || transcoding.format?.mime_type?.includes('mp4')
              ? 'audio/mp4'
              : 'audio/mpeg';
          if (scBufferCache.size >= MAX_SC_BUFFER_ENTRIES) {
            const oldestKey = scBufferCache.keys().next().value;
            if (oldestKey) scBufferCache.delete(oldestKey);
          }
          scBufferCache.set(scId, { buffer, contentType, createdAt: Date.now() });
          return { buffer, contentType };
        } catch {
          // try next transcoding format
        }
      }
      return null;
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
  targetDurationSec?: number
): Promise<ResolvedStreamBundle> {
  const durBucket =
    typeof targetDurationSec === 'number' && Number.isFinite(targetDurationSec) && targetDurationSec > 0
      ? Math.round(targetDurationSec)
      : 0;
  const cacheKey = `${mediaType}:${id}:${title}:${artist}:${durBucket}`.toLowerCase();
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
    }

    const candidates: RankedStream[] = [];
    const expectedFullTrack = !durBucket || durBucket >= 50;

    const addRankedCandidate = (
      url: string | undefined | null,
      baseScore: number,
      candidateDurSec?: number
    ) => {
      if (!url || typeof url !== 'string') return;
      if (!/^https?:\/\//i.test(url) && !url.startsWith('/api/spotify/')) return;
      if (isNonAudioMediaUrl(url)) return;

      const isPreview = isPreviewStreamUrl(url);
      let adjustedScore = baseScore + scoreStreamDurationMatch(candidateDurSec, durBucket);
      if (isPreview && expectedFullTrack) {
        adjustedScore -= 240;
      }
      const isFullLength =
        !isPreview &&
        (typeof candidateDurSec !== 'number' || candidateDurSec <= 0 || candidateDurSec >= 50);

      candidates.push({ url, score: adjustedScore, isFullLength });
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
          const matchScore = scoreAudioCandidate(ep.title, f.value.showName, title, artist);
          if (matchScore >= 35) {
            const proxyUrl = `/api/spotify/stream/proxy?url=${encodeURIComponent(ep.audioUrl)}`;
            addRankedCandidate(proxyUrl, matchScore + 320, ep.durationSec || undefined);
          }
        }
      }
    };

    const runProviderSearch = async (searchQuery: string, minScore: number) => {
      if (!searchQuery) return;
      const [saavnRes, scRes, audiusRes, itunesRes] = await Promise.allSettled([
        isEpisode
          ? Promise.resolve(null)
          : fetchWithTimeout(
              `https://saavn.sumit.co/api/search/songs?query=${encodeURIComponent(searchQuery)}&limit=6`,
              {},
              2800
            ).then((r) => (r.ok ? r.json() : null)),
        searchSoundCloudTracks(searchQuery, 6).catch(() => []),
        isEpisode
          ? Promise.resolve(null)
          : fetchWithTimeout(
              `https://discoveryprovider.audius.co/v1/tracks/search?query=${encodeURIComponent(
                searchQuery
              )}&limit=5`,
              {},
              2800
            ).then((r) => (r.ok ? r.json() : null)),
        fetchWithTimeout(
          `https://itunes.apple.com/search?term=${encodeURIComponent(searchQuery)}&media=${
            isEpisode ? 'podcast' : 'music'
          }&limit=6`,
          {},
          2600
        ).then((r) => (r.ok ? r.json() : null)),
      ]);

      // 1. Direct Saavn CDN 320kbps AAC (full-length, fastest single hop)
      if (saavnRes.status === 'fulfilled' && Array.isArray(saavnRes.value?.data?.results)) {
        for (const item of saavnRes.value.data.results as Array<{
          name?: string;
          duration?: number;
          artists?: { primary?: Array<{ name?: string }> };
          downloadUrl?: Array<{ quality?: string; url?: string }>;
        }>) {
          const dl = Array.isArray(item.downloadUrl) ? item.downloadUrl : [];
          const bestDl =
            dl.find((d) => d.quality === '320kbps')?.url ||
            dl[dl.length - 1]?.url ||
            null;
          if (!bestDl || !/^https?:\/\//i.test(bestDl)) continue;
          const artistNames = (item.artists?.primary || [])
            .map((a) => a.name || '')
            .join(', ');
          const matchScore = scoreAudioCandidate(
            item.name || '',
            artistNames,
            title,
            artist
          );
          if (matchScore >= minScore) {
            const durSec = typeof item.duration === 'number' ? item.duration : undefined;
            const fullBonus = !durSec || durSec >= 50 ? 260 : 0;
            addRankedCandidate(bestDl, matchScore + fullBonus, durSec);
          }
        }
      }

      // 2. SoundCloud v2 full-length streams (global pop, K-pop, phonk, remixes, indie)
      if (scRes.status === 'fulfilled' && Array.isArray(scRes.value)) {
        for (const item of scRes.value) {
          if (!isEpisode && item.durationSec > 0 && (item.durationSec < 50 || item.durationSec > 900)) {
            continue;
          }
          const primaryLower = primaryArtist.toLowerCase();
          const titleHasPrimaryArtist =
            Boolean(primaryLower) && item.title.toLowerCase().includes(primaryLower);
          const artistForScore =
            titleHasPrimaryArtist && !item.artist.toLowerCase().includes(primaryLower)
              ? `${item.artist}, ${primaryArtist}`
              : item.artist;
          const matchScore = scoreAudioCandidate(
            item.title,
            artistForScore,
            title,
            artist
          );
          if (matchScore >= minScore) {
            const scProxyUrl = `/api/spotify/stream/sc?scId=${encodeURIComponent(item.id)}`;
            addRankedCandidate(scProxyUrl, matchScore + 220, item.durationSec || undefined);
          }
        }
      }

      // 3. Audius decentralized full tracks (proxied with CORS + Range)
      if (audiusRes.status === 'fulfilled' && Array.isArray(audiusRes.value?.data)) {
        for (const item of audiusRes.value.data as Array<{
          id?: string;
          title?: string;
          duration?: number;
          user?: { name?: string };
        }>) {
          if (!item.id || !item.title) continue;
          const durSec = typeof item.duration === 'number' ? item.duration : 0;
          if (durSec > 0 && (durSec < 50 || durSec > 900)) continue;
          const matchScore = scoreAudioCandidate(
            item.title,
            item.user?.name || '',
            title,
            artist
          );
          if (matchScore >= minScore) {
            const rawAudiusStream = `https://discoveryprovider.audius.co/v1/tracks/${encodeURIComponent(
              item.id
            )}/stream`;
            const proxyUrl = `/api/spotify/stream/proxy?url=${encodeURIComponent(rawAudiusStream)}`;
            addRankedCandidate(proxyUrl, matchScore + 180, durSec || undefined);
          }
        }
      }

      // 4. iTunes 30s audio preview strictly as last-resort fallback (skip .m4v videos!)
      if (itunesRes.status === 'fulfilled' && Array.isArray(itunesRes.value?.results)) {
        for (const item of itunesRes.value.results as Array<{
          trackName?: string;
          artistName?: string;
          previewUrl?: string;
        }>) {
          if (!item.previewUrl || !/^https?:\/\//i.test(item.previewUrl)) continue;
          if (isNonAudioMediaUrl(item.previewUrl)) continue;
          const matchScore = scoreAudioCandidate(
            item.trackName || '',
            item.artistName || '',
            title,
            artist
          );
          if (matchScore >= minScore) {
            addRankedCandidate(item.previewUrl, matchScore, 30);
          }
        }
      }
    };

    const [_, __, embedPrimary] = await Promise.all([
      query ? runProviderSearch(query, 35) : Promise.resolve(),
      isEpisode ? runPodcastRssSearch() : Promise.resolve(),
      !previewUrl && isSpotifyId
        ? fetchSpotifyEmbedEntity(isEpisode ? 'episode' : 'track', id)
        : Promise.resolve(null),
    ]);

    if (typeof embedPrimary?.audioPreview?.url === 'string') {
      addRankedCandidate(embedPrimary.audioPreview.url, isEpisode ? 110 : 42, 30);
    }

    if (previewUrl && /^https?:\/\//i.test(previewUrl)) {
      addRankedCandidate(previewUrl, 40, 30);
    }

    // Second pass if no confident full-length match yet: query secondary artist & cleaned title alone
    const hasStrongFullMatch = candidates.some((c) => c.isFullLength && c.score >= 220);
    if (!hasStrongFullMatch) {
      const secondaryQuery = secondaryArtist ? `${cleanedTitle} ${secondaryArtist}`.trim() : '';
      const shortTitle = cleanedTitle.split(/\s+/).slice(0, 5).join(' ');
      const retryQueries = Array.from(
        new Set(
          [secondaryQuery, shortTitle]
            .map((q) => q.trim())
            .filter((q) => q && q.toLowerCase() !== query.toLowerCase())
        )
      );

      const [___, embedOther] = await Promise.all([
        Promise.allSettled(retryQueries.map((rq) => runProviderSearch(rq, 22))),
        !previewUrl && isSpotifyId && !embedPrimary?.audioPreview?.url && candidates.length === 0
          ? fetchSpotifyEmbedEntity(isEpisode ? 'track' : 'episode', id)
          : Promise.resolve(null),
      ]);

      if (typeof embedOther?.audioPreview?.url === 'string') {
        addRankedCandidate(embedOther.audioPreview.url, 85, 30);
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const orderedUrls = dedupePlayableUrls(candidates.map((c) => c.url)).slice(0, 4);

    const bundle: ResolvedStreamBundle = {
      streamUrl: orderedUrls[0] || null,
      fallbackStreamUrl: orderedUrls[1] || null,
      candidates: orderedUrls,
    };

    if (bundle.streamUrl) {
      streamResolveCache.set(cacheKey, {
        bundle,
        expiresAt: Date.now() + 30 * 60 * 1000,
      });
    }

    return bundle;
  })();

  streamResolveInFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    streamResolveInFlight.delete(cacheKey);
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
        // Pre-warm top tracks in background so Play starts instantaneously
        void Promise.allSettled(
          combinedTracks.slice(0, 6).map((t) =>
            resolvePlayableStream(
              t.id,
              t.title,
              t.artist,
              t.fallbackStreamUrl,
              'track',
              t.duration
            )
          )
        );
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

      return res.status(404).json({ error: 'Track not found on Spotify' });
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
    try {
      const resolved = await resolveSoundCloudAudioBuffer(scId);
      if (!resolved) {
        return res.status(404).json({ error: 'SoundCloud stream unavailable' });
      }
      return serveBufferWithRange(req, res, resolved.buffer, resolved.contentType);
    } catch {
      return res.status(502).json({ error: 'Unable to stream SoundCloud audio' });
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

    try {
      const bundle = await resolvePlayableStream(
        id,
        title,
        artist,
        preview,
        mediaType,
        targetDurationSec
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
    const items = Array.isArray(req.body?.tracks) ? req.body.tracks.slice(0, 8) : [];
    void Promise.allSettled(
      items.map(
        (t: {
          id?: string;
          title?: string;
          artist?: string;
          duration?: number;
          fallbackStreamUrl?: string;
          type?: string;
        }) =>
          resolvePlayableStream(
            extractSpotifyId(String(t?.id || '')),
            String(t?.title || ''),
            String(t?.artist || ''),
            typeof t?.fallbackStreamUrl === 'string' ? t.fallbackStreamUrl : undefined,
            t?.type === 'episode' ? 'episode' : 'track',
            typeof t?.duration === 'number' && Number.isFinite(t.duration) && t.duration > 0
              ? Math.round(t.duration)
              : undefined
          )
      )
    );
    return res.json({ warmed: items.length });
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
          if (candidateUrl.startsWith('/api/spotify/stream/proxy')) {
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
    // Pre-warm Spotify session token on startup so first user query is immediate
    void obtainSpotifySession(false).catch(() => {});
  });
}

createApp().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

export { SPOTIFY_FALLBACK_COVER_SVG };
