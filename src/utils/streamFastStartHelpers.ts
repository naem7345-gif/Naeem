import type { RankedStreamCandidateLike } from './searchWarmHelpers.ts';

export type StreamProviderKind =
  | 'saavn'
  | 'gdstudio'
  | 'soundcloud'
  | 'spotify-cdn'
  | 'itunes'
  | 'deezer'
  | 'audius'
  | 'other';

export function classifyStreamProvider(url: string): StreamProviderKind {
  const lower = url.toLowerCase();
  if (lower.includes('p.scdn.co/')) return 'spotify-cdn';
  if (lower.includes('saavncdn.com') || lower.includes('aac.saavncdn')) return 'saavn';
  if (lower.startsWith('/api/spotify/stream/gd')) return 'gdstudio';
  if (lower.startsWith('/api/spotify/stream/sc') || lower.includes('sndcdn.com')) {
    return 'soundcloud';
  }
  if (lower.includes('itunes.apple.com') || lower.includes('mzstatic.com')) return 'itunes';
  if (lower.includes('dzcdn.net')) return 'deezer';
  if (lower.includes('audius.co')) return 'audius';
  return 'other';
}

export function isOfficialSpotifyAudioUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  return /^https:\/\/p\.scdn\.co\/mp3-preview\/[A-Za-z0-9_-]+/i.test(url.trim());
}

/**
 * Extracts an official Spotify p.scdn.co audio URL from Spotify Track or Embed HTML
 * when structured JSON does not expose audioPreview.url directly.
 */
export function extractSpotifyPreviewUrlFromHtml(html: string): string | null {
  if (!html || typeof html !== 'string') return null;
  const match = html.match(/https:\/\/p\.scdn\.co\/mp3-preview\/[A-Za-z0-9_-]+(?:\?[^"'\\<\s]+)?/i);
  if (!match?.[0]) return null;
  return match[0].replace(/\\u0026/g, '&');
}

/**
 * Selects a deduplicated, provider-diverse list of playable stream URLs sorted by
 * score so that multiple hits from one preview provider (e.g., 4 Deezer results)
 * can never crowd out faster, CORS-enabled fallbacks like Spotify's p.scdn.co CDN
 * or Apple's iTunes CDN.
 */
export function selectDiverseStreamCandidates(
  candidates: readonly RankedStreamCandidateLike[],
  maxCount = 5
): string[] {
  const sorted = [...candidates]
    .filter((c) => Boolean(c?.url && typeof c.url === 'string'))
    .sort((a, b) => {
      if (a.isFullLength !== b.isFullLength) {
        return a.isFullLength ? -1 : 1;
      }
      return b.score - a.score;
    });

  const seenUrls = new Set<string>();
  const providerCounts = new Map<StreamProviderKind, number>();
  const selected: string[] = [];

  for (const cand of sorted) {
    const url = cand.url.trim();
    if (!url || seenUrls.has(url)) continue;
    const isValid = /^https?:\/\//i.test(url) || url.startsWith('/api/spotify/');
    if (!isValid) continue;

    const provider = classifyStreamProvider(url);
    const currentCount = providerCounts.get(provider) || 0;
    const cap =
      provider === 'deezer' || provider === 'itunes' || provider === 'spotify-cdn' ? 1 : 2;
    if (currentCount >= cap) continue;

    seenUrls.add(url);
    providerCounts.set(provider, currentCount + 1);
    selected.push(url);
    if (selected.length >= maxCount) break;
  }

  return selected;
}

/**
 * Returns true when we already have an official Spotify CDN audio stream
 * (p.scdn.co) from the exact Spotify Track ID so the server can fast-return
 * immediately after full-track providers miss instead of blocking on slower
 * secondary searches.
 */
export function shouldFastReturnWithSpotifyPreview(
  candidates: readonly RankedStreamCandidateLike[]
): boolean {
  return candidates.some((c) => isOfficialSpotifyAudioUrl(c.url));
}

/**
 * Keeps cache TTL shorter (5 min) when a bundle includes short-lived signed
 * Deezer HMAC URLs (hdnea=exp=...) so cached stream links never expire and 502.
 */
export function computeStreamBundleCacheTtlMs(urls: readonly string[]): number {
  const hasShortLivedSignedUrl = urls.some((u) => {
    const lower = u.toLowerCase();
    return lower.includes('dzcdn.net') || lower.includes('hdnea=');
  });
  return hasShortLivedSignedUrl ? 5 * 60 * 1000 : 30 * 60 * 1000;
}
