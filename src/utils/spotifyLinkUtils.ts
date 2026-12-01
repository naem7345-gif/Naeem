export type SpotifyEntityType =
  | 'track'
  | 'album'
  | 'playlist'
  | 'artist'
  | 'episode'
  | 'show';

export interface ParsedSpotifyLink {
  type: SpotifyEntityType;
  id: string;
  canonicalUrl: string;
  oembedApiUrl: string;
  embedUrl: string;
}

const VALID_ENTITY_TYPES = new Set<SpotifyEntityType>([
  'track',
  'album',
  'playlist',
  'artist',
  'episode',
  'show',
]);

const ALLOWED_SPOTIFY_HOSTS = new Set<string>([
  'open.spotify.com',
  'play.spotify.com',
]);

const SPOTIFY_ID_PATTERN = /^[A-Za-z0-9]{15,30}$/;
const SPOTIFY_TRACK_EMBED_ID_PATTERN = /^[A-Za-z0-9]{20,24}$/;

export interface SpotifyEmbeddableTrackLike {
  id?: string | null;
  quality?: string | null;
  streamUrl?: string | null;
}

function isValidEntityType(value: string): value is SpotifyEntityType {
  return VALID_ENTITY_TYPES.has(value as SpotifyEntityType);
}

export function buildCanonicalSpotifyUrl(type: SpotifyEntityType, id: string): string {
  return `https://open.spotify.com/${type}/${id}`;
}

export function buildSpotifyOembedApiUrl(type: SpotifyEntityType, id: string): string {
  const canonicalUrl = buildCanonicalSpotifyUrl(type, id);
  return `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`;
}

export function buildSafeSpotifyEmbedUrl(type: SpotifyEntityType, id: string): string {
  return `https://open.spotify.com/embed/${type}/${id}?utm_source=oembed&theme=0`;
}

/**
 * Checks whether a catalog track represents an authentic Spotify track/episode
 * (excluding local audio files, offline-only IDs, or non-Spotify fallback IDs).
 */
export function isSpotifyEmbeddableTrack(
  track: SpotifyEmbeddableTrackLike | null | undefined
): boolean {
  if (!track || typeof track.id !== 'string') return false;
  if (track.quality === 'Local File') return false;
  return SPOTIFY_TRACK_EMBED_ID_PATTERN.test(track.id.trim());
}

/**
 * Builds the official Spotify Embed iframe URL (`utm_source=generator`) for a
 * validated Spotify track or podcast episode. Returns null if the track cannot
 * be safely embedded.
 */
export function buildTrackSpotifyEmbedUrl(
  track: SpotifyEmbeddableTrackLike | null | undefined
): string | null {
  if (!isSpotifyEmbeddableTrack(track)) return null;
  const cleanId = track!.id!.trim();
  const isEpisode =
    track?.quality === 'Spotify Podcast' ||
    (typeof track?.streamUrl === 'string' && track.streamUrl.includes('type=episode'));
  const entityType: SpotifyEntityType = isEpisode ? 'episode' : 'track';
  return `https://open.spotify.com/embed/${entityType}/${cleanId}?utm_source=generator`;
}

function buildParsedResult(type: SpotifyEntityType, id: string): ParsedSpotifyLink {
  return {
    type,
    id,
    canonicalUrl: buildCanonicalSpotifyUrl(type, id),
    oembedApiUrl: buildSpotifyOembedApiUrl(type, id),
    embedUrl: buildSafeSpotifyEmbedUrl(type, id),
  };
}

function parseSpotifyUrlInternal(raw: string, depth: number): ParsedSpotifyLink | null {
  if (depth > 2) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return null;

  // Handle Spotify URIs: spotify:track:0VjIjW4GlUZAMYd2vXMi3b
  const uriMatch = trimmed.match(/^spotify:(track|album|playlist|artist|episode|show):([A-Za-z0-9]{15,30})$/i);
  if (uriMatch) {
    const type = uriMatch[1].toLowerCase();
    const id = uriMatch[2];
    if (isValidEntityType(type) && SPOTIFY_ID_PATTERN.test(id)) {
      return buildParsedResult(type, id);
    }
    return null;
  }

  // Allow bare open.spotify.com/... or play.spotify.com/... without scheme
  let candidateUrl = trimmed;
  if (/^(open|play)\.spotify\.com\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_SPOTIFY_HOSTS.has(host)) {
    return null;
  }

  const segments = parsed.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) return null;

  // Handle Spotify oEmbed URLs: https://open.spotify.com/oembed?url=...
  if (segments[0].toLowerCase() === 'oembed') {
    const innerUrl = parsed.searchParams.get('url');
    if (!innerUrl) return null;
    return parseSpotifyUrlInternal(innerUrl, depth + 1);
  }

  // Strip optional leading locale (/intl-en, /intl-hi) or /embed or /user/<name>
  let idx = 0;
  if (/^intl-[a-z0-9-]+$/i.test(segments[idx])) {
    idx += 1;
  }
  if (segments[idx]?.toLowerCase() === 'embed') {
    idx += 1;
  }
  if (segments[idx]?.toLowerCase() === 'user' && segments.length >= idx + 4) {
    idx += 2;
  }

  const rawType = segments[idx]?.toLowerCase() || '';
  const rawId = segments[idx + 1] || '';

  if (!isValidEntityType(rawType) || !SPOTIFY_ID_PATTERN.test(rawId)) {
    return null;
  }

  return buildParsedResult(rawType, rawId);
}

/**
 * Parses a Spotify track, album, playlist, artist, episode, show, embed, oEmbed,
 * or Spotify URI string into a strictly validated canonical Spotify reference.
 * Returns null for non-Spotify inputs, plain search queries, or untrusted hosts.
 */
export function parseSpotifyLink(rawInput: string): ParsedSpotifyLink | null {
  if (typeof rawInput !== 'string') return null;
  return parseSpotifyUrlInternal(rawInput, 0);
}

/**
 * Validates that a thumbnail URL returned from Spotify oEmbed is served over HTTPS
 * from an official Spotify CDN hostname.
 */
export function isSafeSpotifyThumbnailUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'i.scdn.co' ||
      host.endsWith('.scdn.co') ||
      host.endsWith('.spotifycdn.com')
    );
  } catch {
    return false;
  }
}

export function formatSpotifyEntityLabel(type: SpotifyEntityType): string {
  switch (type) {
    case 'track':
      return 'Track';
    case 'album':
      return 'Album';
    case 'playlist':
      return 'Playlist';
    case 'artist':
      return 'Artist';
    case 'episode':
      return 'Podcast Episode';
    case 'show':
      return 'Podcast Show';
  }
}
