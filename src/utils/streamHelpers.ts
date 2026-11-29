const DEFAULT_REMOTE_STREAM_ORIGIN = 'https://headphonix2.vercel.app';

export function cleanSearchTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\([^)]*(from|feat\.?|ft\.?|featuring|ost|soundtrack|version|remaster|remix|deluxe|bonus|motion picture)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+-\s+(from|feat\.?|ft\.?|remaster|remix|single|radio edit|acoustic|live).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeRemoteStreamUrl(
  rawUrl: string | undefined | null,
  baseOrigin: string = DEFAULT_REMOTE_STREAM_ORIGIN
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }

  const origin = baseOrigin.replace(/\/+$/, '');
  if (trimmed.startsWith('/api/track/')) {
    return `${origin}/api/v1${trimmed.slice(4)}`;
  }
  if (trimmed.startsWith('/')) {
    return `${origin}${trimmed}`;
  }
  return `${origin}/${trimmed}`;
}

export function dedupeStreamUrls(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!/^https?:\/\//i.test(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function dedupePlayableUrls(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    if (!raw || typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    const isValid = /^https?:\/\//i.test(trimmed) || trimmed.startsWith('/api/spotify/');
    if (!isValid || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function isNonAudioMediaUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  if (/\.m4v(\?|$)/i.test(lower)) return true;
  if (lower.includes('video-ssl.itunes.apple.com')) return true;
  if (/\/video\//i.test(lower)) return true;
  return false;
}

export function isPreviewStreamUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const lower = url.toLowerCase();
  return (
    lower.includes('audiopreview') ||
    lower.includes('p.scdn.co/mp3-preview') ||
    lower.includes('cf-preview-media.sndcdn.com')
  );
}

export function scoreStreamDurationMatch(
  candidateSec: number | undefined | null,
  targetSec: number | undefined | null
): number {
  if (
    typeof candidateSec !== 'number' ||
    !Number.isFinite(candidateSec) ||
    candidateSec <= 0 ||
    typeof targetSec !== 'number' ||
    !Number.isFinite(targetSec) ||
    targetSec <= 0
  ) {
    return 0;
  }

  if (candidateSec <= 35 && targetSec >= 60) {
    return -240;
  }

  const diff = Math.abs(candidateSec - targetSec);
  if (diff <= 15) return 70;
  if (diff <= 35) return 30;

  if (candidateSec > Math.max(targetSec * 2.2, 600)) {
    return -220;
  }

  return 0;
}

export function scoreAudioCandidate(
  candidateTitle: string,
  candidateArtist: string,
  targetTitle: string,
  targetArtist: string
): number {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const ct = norm(candidateTitle);
  const ca = norm(candidateArtist);
  const ttRaw = norm(targetTitle);
  const ttClean = norm(cleanSearchTitle(targetTitle));
  const ta = norm(targetArtist);

  if (!ct) return -100;

  let score = 0;
  if (ct === ttRaw || (ttClean && ct === ttClean)) {
    score += 120;
  } else if (
    (ttClean && (ct.includes(ttClean) || ttClean.includes(ct))) ||
    (ttRaw && (ct.includes(ttRaw) || ttRaw.includes(ct)))
  ) {
    score += 75;
  } else {
    const targetWords = (ttClean || ttRaw)
      .split(' ')
      .filter((w) => w.length >= 3 || /[^\x00-\x7F]/.test(w));
    if (targetWords.length > 0) {
      const matched = targetWords.filter((w) => ct.includes(w)).length;
      if (matched === targetWords.length) score += 55;
      else if (matched > 0) score += Math.round((matched / targetWords.length) * 35);
    }
  }

  const artistParts = ta
    .split(/[&,]/)
    .map((a) => a.trim())
    .filter((a) => a.length >= 2 || /[^\x00-\x7F]/.test(a));
  if (artistParts.some((part) => ca.includes(part))) {
    score += 45;
  }

  const noiseRegex =
    /\b(karaoke|instrumental|tribute|cover|lofi|slowed|reverb|8d audio|ringtone|sped up|nightcore|1 hour|loop|guitar cover|piano version)\b/i;
  if (noiseRegex.test(candidateTitle) && !noiseRegex.test(targetTitle)) {
    score -= 80;
  }

  return score;
}
