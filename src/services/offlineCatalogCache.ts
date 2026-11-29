import { Album, Artist, Playlist, PodcastCatalog, Track } from '../types/spotify';

const CACHE_KEY_HOME = 'rhythma.offline.homeCatalog.v1';
const CACHE_KEY_PODCASTS = 'rhythma.offline.podcastCatalog.v1';
const CACHE_KEY_LIBRARY = 'rhythma.offline.userLibrary.v1';
const CACHE_KEY_MANUAL_OFFLINE = 'rhythma.offline.manualMode.v1';

export interface CachedHomeCatalogPayload {
  tracks: Track[];
  freshTracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
  updatedAt: number;
}

export interface CachedUserLibraryPayload {
  likedTrackIds: string[];
  likedTrackMap: Record<string, Track>;
  customPlaylists: Playlist[];
  recentlyPlayedTracks: Track[];
}

function safeReadJson<T>(key: string): T | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function saveCachedHomeCatalog(payload: Omit<CachedHomeCatalogPayload, 'updatedAt'>): void {
  safeWriteJson(CACHE_KEY_HOME, {
    tracks: payload.tracks.slice(0, 30),
    freshTracks: payload.freshTracks.slice(0, 24),
    artists: payload.artists.slice(0, 20),
    albums: payload.albums.slice(0, 24),
    playlists: payload.playlists.slice(0, 20),
    updatedAt: Date.now(),
  } satisfies CachedHomeCatalogPayload);
}

export function loadCachedHomeCatalog(): CachedHomeCatalogPayload | null {
  return safeReadJson<CachedHomeCatalogPayload>(CACHE_KEY_HOME);
}

export function saveCachedPodcastCatalog(payload: PodcastCatalog): void {
  safeWriteJson(CACHE_KEY_PODCASTS, {
    episodes: payload.episodes.slice(0, 20),
    shows: payload.shows.slice(0, 14),
    playlists: payload.playlists.slice(0, 14),
  } satisfies PodcastCatalog);
}

export function loadCachedPodcastCatalog(): PodcastCatalog | null {
  return safeReadJson<PodcastCatalog>(CACHE_KEY_PODCASTS);
}

export function saveCachedUserLibrary(payload: CachedUserLibraryPayload): void {
  safeWriteJson(CACHE_KEY_LIBRARY, {
    likedTrackIds: payload.likedTrackIds.slice(0, 200),
    likedTrackMap: payload.likedTrackMap,
    customPlaylists: payload.customPlaylists.slice(0, 40),
    recentlyPlayedTracks: payload.recentlyPlayedTracks.slice(0, 20),
  } satisfies CachedUserLibraryPayload);
}

export function loadCachedUserLibrary(): CachedUserLibraryPayload | null {
  return safeReadJson<CachedUserLibraryPayload>(CACHE_KEY_LIBRARY);
}

export function loadManualOfflinePreference(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(CACHE_KEY_MANUAL_OFFLINE) === '1';
  } catch {
    return false;
  }
}

export function saveManualOfflinePreference(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CACHE_KEY_MANUAL_OFFLINE, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}
