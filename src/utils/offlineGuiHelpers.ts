import { Album, Artist, DownloadedTrackEntry, Playlist, Track } from '../types/spotify';

export type OfflineEntryFilter = 'all' | 'downloaded' | 'local';

export function inferTrackMetaFromFilename(filename: string): { title: string; artist: string } {
  const withoutExt = filename.replace(/\.[^/.]+$/, '').trim();
  const normalized = withoutExt
    .replace(/[_]+/g, ' ')
    .replace(/^\d{1,3}[\s._-]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return { title: 'Untitled Audio', artist: 'Local Audio' };
  }

  const parts = normalized.split(/\s+-\s+/);
  if (parts.length >= 2) {
    const artist = parts[0].trim();
    const title = parts.slice(1).join(' - ').trim();
    if (artist && title) {
      return { title, artist };
    }
  }

  return { title: normalized, artist: 'Local Audio' };
}

export function isLocalFileEntry(
  entry: Pick<DownloadedTrackEntry, 'id' | 'source' | 'track'>
): boolean {
  return (
    entry.source === 'local' ||
    entry.id.startsWith('local-') ||
    entry.track.quality === 'Local File'
  );
}

export function filterOfflineEntries(
  entries: DownloadedTrackEntry[],
  query: string,
  filter: OfflineEntryFilter = 'all'
): DownloadedTrackEntry[] {
  const q = query.trim().toLowerCase();

  return entries.filter((entry) => {
    const isLocal = isLocalFileEntry(entry);
    if (filter === 'local' && !isLocal) return false;
    if (filter === 'downloaded' && isLocal) return false;

    if (!q) return true;

    const hay = [
      entry.track.title,
      entry.track.artist,
      entry.track.album,
      entry.track.quality || '',
    ]
      .join(' ')
      .toLowerCase();

    return hay.includes(q);
  });
}

export interface OfflineSearchCatalogInput {
  tracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
}

export interface OfflineSearchResults {
  tracks: Track[];
  artists: Artist[];
  albums: Album[];
  playlists: Playlist[];
  episodes: Track[];
  shows: Artist[];
}

export function buildOfflineSearchResults(
  query: string,
  offlineEntries: DownloadedTrackEntry[],
  localCatalog?: OfflineSearchCatalogInput
): OfflineSearchResults {
  const q = query.trim().toLowerCase();
  const offlineTracks = offlineEntries.map((e) => e.track);

  const mergedTrackMap = new Map<string, Track>();
  for (const t of offlineTracks) {
    mergedTrackMap.set(t.id, t);
  }
  for (const t of localCatalog?.tracks || []) {
    if (!mergedTrackMap.has(t.id)) {
      mergedTrackMap.set(t.id, t);
    }
  }

  const allTracks = Array.from(mergedTrackMap.values());
  const matchesQuery = (text?: string) => (text || '').toLowerCase().includes(q);

  const tracks = q
    ? allTracks.filter(
        (t) => matchesQuery(t.title) || matchesQuery(t.artist) || matchesQuery(t.album)
      )
    : allTracks;

  const episodes = tracks.filter(
    (t) =>
      t.quality === 'Spotify Podcast' ||
      Boolean(t.streamUrl && t.streamUrl.includes('type=episode'))
  );

  const artists = (localCatalog?.artists || []).filter((a) =>
    q ? matchesQuery(a.name) || matchesQuery(a.bio) : true
  );

  const shows = artists.filter((a) => a.monthlyListeners.toLowerCase().includes('podcast'));

  const albums = (localCatalog?.albums || []).filter((a) =>
    q ? matchesQuery(a.title) || matchesQuery(a.artist) : true
  );

  const playlists = (localCatalog?.playlists || []).filter((p) =>
    q ? matchesQuery(p.title) || matchesQuery(p.owner) || matchesQuery(p.description) : true
  );

  return {
    tracks,
    artists,
    albums,
    playlists,
    episodes,
    shows,
  };
}

export function getOfflineStatusSummary(
  isOnline: boolean,
  isManualOffline: boolean,
  offlineCount: number
): {
  isOfflineMode: boolean;
  reason: 'disconnected' | 'manual' | 'online';
  headline: string;
  subtext: string;
} {
  const isOfflineMode = !isOnline || isManualOffline;
  if (!isOnline) {
    return {
      isOfflineMode: true,
      reason: 'disconnected',
      headline: 'You are offline',
      subtext:
        offlineCount > 0
          ? `${offlineCount} ${offlineCount === 1 ? 'track' : 'tracks'} ready in Offline Player`
          : 'Import local audio files or reconnect to stream online music',
    };
  }
  if (isManualOffline) {
    return {
      isOfflineMode: true,
      reason: 'manual',
      headline: 'Offline Mode active',
      subtext:
        offlineCount > 0
          ? `Playing from ${offlineCount} saved ${offlineCount === 1 ? 'track' : 'tracks'} & cached library`
          : 'Zero-network mode active — import local audio or play cached tracks',
    };
  }
  return {
    isOfflineMode: false,
    reason: 'online',
    headline: 'Online',
    subtext: `${offlineCount} offline ${offlineCount === 1 ? 'track' : 'tracks'} saved`,
  };
}
