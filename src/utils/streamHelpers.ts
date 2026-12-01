const DEFAULT_REMOTE_STREAM_ORIGIN = 'https://headphonix2.vercel.app';

const HTML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&quot;': '"',
  '&#39;': "'",
  '&#039;': "'",
  '&apos;': "'",
  '&lt;': '<',
  '&gt;': '>',
  '&nbsp;': ' ',
};

function decodeBasicEntities(raw: string): string {
  if (!raw || !raw.includes('&')) return raw;
  return raw
    .replace(/&(?:amp|quot|#39|#039|apos|lt|gt|nbsp);/gi, (m) => HTML_ENTITY_MAP[m.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : ' ';
    });
}

/**
 * Strips Latin combining diacritics (e.g. ã -> a, é -> e, ñ -> n) while
 * preserving non-Latin scripts (Devanagari, CJK, Cyrillic, Arabic, Hangul).
 */
export function normalizeComparableText(raw: string): string {
  if (!raw) return '';
  return decodeBasicEntities(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanSearchTitle(rawTitle: string): string {
  return decodeBasicEntities(rawTitle)
    .replace(
      /\([^)]*(from|feat\.?|ft\.?|featuring|with\s|ost|soundtrack|version|remaster|remix|deluxe|bonus|motion picture)[^)]*\)/gi,
      ' '
    )
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(
      /\s+-\s+(from|feat\.?|ft\.?|remaster|remix|single|radio edit|acoustic|live|slowed|sped up).*$/i,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits multi-artist credits BEFORE punctuation normalization so commas,
 * ampersands, and feature markers yield every individual artist name.
 */
export function extractArtistNames(rawArtist: string): string[] {
  if (!rawArtist) return [];
  const decoded = decodeBasicEntities(rawArtist);
  const rawParts = decoded.split(
    /\s*(?:,|&|;|\/|\||\bfeat\.?\b|\bft\.?\b|\bfeaturing\b|\bwith\b|\bx\b|\band\b)\s*/i
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of rawParts) {
    const cleaned = normalizeComparableText(part);
    if (!cleaned) continue;
    if (cleaned.length < 2 && !/[^\x00-\x7F]/.test(cleaned)) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

const GENERIC_ARTIST_STOPWORDS = new Set([
  'the',
  'and',
  'music',
  'official',
  'records',
  'songs',
  'song',
  'best',
  'hits',
  'feat',
  'ft',
  'dj',
  'mc',
  'lil',
  'big',
  'young',
  'yung',
  'king',
  'queen',
  'band',
  'boys',
  'girls',
  'singh',
  'khan',
  'kumar',
  'sharma',
  'kapoor',
  'verma',
  'patel',
  'radio',
  'audio',
  'sound',
  'piano',
  'cover',
  'covers',
  'karaoke',
  'tribute',
]);

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholePhrase(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  if (haystack === needle) return true;
  if (/[^\x00-\x7F]/.test(needle)) {
    return haystack.includes(needle);
  }
  const re = new RegExp(`(?:^|\\s)${escapeRegExp(needle)}(?:$|\\s)`);
  return re.test(haystack);
}

const DERIVATIVE_NOISE_PATTERNS: Array<{ key: string; pattern: RegExp }> = [
  { key: 'karaoke', pattern: /\bkaraoke\b/i },
  { key: 'instrumental', pattern: /\binstrumental\b/i },
  { key: 'tribute', pattern: /\btribute\b/i },
  { key: 'cover', pattern: /\bcovers?\b/i },
  { key: 'lofi', pattern: /\b(?:lofi|lo[\s-]?fi)\b/i },
  { key: 'slowed', pattern: /\bslowed\b/i },
  { key: 'reverb', pattern: /\breverb\b/i },
  { key: '8d', pattern: /\b8d(?:\s+audio)?\b/i },
  { key: 'ringtone', pattern: /\bringtone\b/i },
  { key: 'sped up', pattern: /\b(?:sped[\s-]?up|speed[\s-]?up)\b/i },
  { key: 'nightcore', pattern: /\bnightcore\b/i },
  { key: '1 hour', pattern: /\b(?:1\s*hour|one\s*hour|10\s*hours?)\b/i },
  { key: 'loop', pattern: /\bloop(?:ed)?\b/i },
  { key: 'piano', pattern: /\bpiano\b/i },
  { key: 'strings', pattern: /\bstrings\b/i },
  { key: 'guitar', pattern: /\bguitar\b/i },
  { key: 'violin', pattern: /\bviolin\b/i },
  { key: 'flute', pattern: /\bflute\b/i },
  { key: 'cello', pattern: /\bcello\b/i },
  { key: 'orchestral', pattern: /\borchestr(?:a|al)\b/i },
  { key: 'music box', pattern: /\bmusic\s+box\b/i },
  { key: 'lullaby', pattern: /\blullaby\b/i },
  { key: 'acoustic', pattern: /\bacoustic\b/i },
  { key: 'unplugged', pattern: /\bunplugged\b/i },
  { key: 'remix', pattern: /\bremix\b/i },
  { key: 'techno', pattern: /\b(?:techno|hypertechno)\b/i },
  { key: 'hardstyle', pattern: /\bhardstyle\b/i },
  { key: 'house', pattern: /\b(?:afro\s*house|chill\s*house|deep\s*house|house\s+version|house\s+remix)\b/i },
  { key: 'ambient', pattern: /\bambient(?:\s+version)?\b/i },
  { key: 'epic version', pattern: /\bepic\s+version\b/i },
  { key: 'mashup', pattern: /\b(?:mashup|medley)\b/i },
  { key: 'remake', pattern: /\b(?:remake|rework|bootleg|flip)\b/i },
  { key: 'edit', pattern: /\b(?:edit|tik\s*tok\s*(?:remix|edit|version))\b/i },
  { key: 'mix', pattern: /\b(?:desi\s+mix|club\s+mix|dj\s+mix|party\s+mix|songs?\s+mix|extended\s+mix|mega\s*mix|\bmix\s+\d{4})\b/i },
  { key: 'dj', pattern: /\bdj\s+[a-z]/i },
  { key: 'acapella', pattern: /\b(?:a\s*cap+el+a|vocals?\s+only|isolated\s+vocals?)\b/i },
  { key: 'unreleased', pattern: /\b(?:unreleased|demo|snippet|preview|teaser|leaked?|og\s+outro|adlibs?)\b/i },
  { key: 'holiday', pattern: /\b(?:christmas|holiday|halloween|special)\b/i },
  { key: 'type beat', pattern: /\b(?:type\s+beat|beats?\s+remix)\b/i },
  { key: 'fan version', pattern: /\((?!album|original|single|radio|explicit|clean|official|studio|full)[^)]{1,28}\bversion\)/i },
  { key: 'bass boosted', pattern: /\b(?:bass\s+boosted|more\s+bass)\b/i },
  { key: 'reprise', pattern: /\breprise\b/i },
  { key: 'live', pattern: /\b(?:live\s+(?:at|from|in|version|performance)|grammy\s+awards?)\b/i },
  { key: 'gender version', pattern: /\b(?:female|male)\s+version\b/i },
  { key: 'status', pattern: /\b(?:whatsapp|status|tutorial|reaction)\b/i },
];

const FAKE_COVER_ARTIST_PATTERN =
  /\b(karaoke|piano|tribute|cover|covers|instrumental|lullaby|sound\s+tower|sunset\s+roses|shadow\s+tower|capybara\s+piano|piano\s+glow|atlantic\s+notes|penguin\s+piano|chill\s+darling|hyperave|teknodyn|zzang)\b/i;

export interface AudioCandidateEvaluation {
  score: number;
  titleScore: number;
  artistScore: number;
  titleMatched: boolean;
  artistMatched: boolean;
  hasUnrequestedNoise: boolean;
  isReliableMatch: boolean;
}

function stripMatchedArtistsFromCandidateTitle(
  normalizedCandidateTitle: string,
  targetArtists: string[]
): string {
  let stripped = normalizedCandidateTitle;
  for (const art of targetArtists) {
    if (art.length < 3) continue;
    if (stripped.startsWith(`${art} `)) {
      stripped = stripped.slice(art.length).trim();
    } else if (stripped.endsWith(` ${art}`)) {
      stripped = stripped.slice(0, stripped.length - art.length).trim();
    }
  }
  return stripped || normalizedCandidateTitle;
}

export function evaluateAudioCandidateMatch(
  candidateTitle: string,
  candidateArtist: string,
  targetTitle: string,
  targetArtist: string
): AudioCandidateEvaluation {
  const decodedCandTitle = decodeBasicEntities(candidateTitle || '');
  const decodedCandArtist = decodeBasicEntities(candidateArtist || '');
  const decodedTargetTitle = decodeBasicEntities(targetTitle || '');
  const decodedTargetArtist = decodeBasicEntities(targetArtist || '');

  const ct = normalizeComparableText(decodedCandTitle);
  const ctClean = normalizeComparableText(cleanSearchTitle(decodedCandTitle));
  const ca = normalizeComparableText(decodedCandArtist);
  const ttRaw = normalizeComparableText(decodedTargetTitle);
  const ttClean = normalizeComparableText(cleanSearchTitle(decodedTargetTitle)) || ttRaw;

  if (!ct || !ttRaw) {
    return {
      score: -120,
      titleScore: 0,
      artistScore: 0,
      titleMatched: false,
      artistMatched: false,
      hasUnrequestedNoise: false,
      isReliableMatch: false,
    };
  }

  const targetArtists = extractArtistNames(decodedTargetArtist);
  const candArtists = extractArtistNames(decodedCandArtist);

  // 1. Artist evaluation (checks candidateArtist AND candidateTitle for "Artist - Song" uploads)
  let artistScore = 0;
  let artistMatched = false;

  if (targetArtists.length > 0) {
    let matchedArtistCount = 0;
    let strongArtistHit = false;

    for (const tArt of targetArtists) {
      const exactInCandArtists = candArtists.some(
        (cArt) => cArt === tArt || containsWholePhrase(cArt, tArt) || (cArt.length >= 4 && containsWholePhrase(tArt, cArt))
      );
      const inCandArtistStr = containsWholePhrase(ca, tArt);
      const inCandTitleStr =
        (tArt.includes(' ') || tArt.length >= 4 || /[^\x00-\x7F]/.test(tArt)) &&
        !GENERIC_ARTIST_STOPWORDS.has(tArt) &&
        containsWholePhrase(ct, tArt);

      if (exactInCandArtists || inCandArtistStr) {
        matchedArtistCount += 1;
        strongArtistHit = true;
      } else if (inCandTitleStr) {
        matchedArtistCount += 1;
      } else {
        // Check distinctive non-generic tokens inside multi-word artist name (e.g. "Gaga", "Dosanjh", "Sheeran")
        const tokens = tArt
          .split(' ')
          .filter((w) => (w.length >= 4 || /[^\x00-\x7F]/.test(w)) && !GENERIC_ARTIST_STOPWORDS.has(w));
        if (tokens.length > 0) {
          const tokenHitsInArtist = tokens.filter((w) => containsWholePhrase(ca, w)).length;
          const tokenHitsInTitle = tokens.filter((w) => containsWholePhrase(ct, w)).length;
          if (
            tokenHitsInArtist === tokens.length ||
            (tokens.length >= 2 && tokenHitsInArtist >= 1 && candArtists.length > 0)
          ) {
            matchedArtistCount += 1;
            strongArtistHit = true;
          } else if (tokens.length >= 2 && tokenHitsInTitle === tokens.length) {
            matchedArtistCount += 1;
          }
        }
      }
    }

    if (matchedArtistCount > 0) {
      artistMatched = true;
      artistScore = strongArtistHit ? 65 : 50;
      if (matchedArtistCount >= 2) {
        artistScore += 15;
      }
    } else {
      // Strong mismatch penalty prevents fake cover bands (e.g. "Sunset Roses", "Sound Tower")
      artistScore = -135;
    }
  }

  // 2. Title evaluation (comparing both raw/cleaned and artist-stripped candidate titles)
  const ctVariants = Array.from(
    new Set(
      [
        ct,
        ctClean,
        stripMatchedArtistsFromCandidateTitle(ct, targetArtists),
        stripMatchedArtistsFromCandidateTitle(ctClean, targetArtists),
      ].filter(Boolean)
    )
  );

  const targetWords = ttClean
    .split(' ')
    .filter((w) => w.length >= 2 || /[^\x00-\x7F]/.test(w));

  let titleScore = 0;
  let titleMatched = false;

  if (ctVariants.some((v) => v === ttRaw || v === ttClean)) {
    titleScore = 120;
    titleMatched = true;
  } else if (
    ctVariants.some(
      (v) =>
        (ttClean.length >= 3 && containsWholePhrase(v, ttClean)) ||
        (ttRaw.length >= 3 && containsWholePhrase(v, ttRaw))
    )
  ) {
    titleScore = 90;
    titleMatched = true;
  } else {
    // Only reward candidate-inside-target if candidate covers >= 70% of target words & length >= 4
    const substantialSubset = ctVariants.some((v) => {
      if (v.length < 4 || !containsWholePhrase(ttClean, v)) return false;
      const vWords = v.split(' ').filter((w) => w.length >= 2 || /[^\x00-\x7F]/.test(w));
      return targetWords.length > 0 && vWords.length / targetWords.length >= 0.7;
    });

    if (substantialSubset) {
      titleScore = 72;
      titleMatched = true;
    } else if (targetWords.length > 0) {
      const matchedWords = targetWords.filter((w) => containsWholePhrase(ct, w)).length;
      const coverage = matchedWords / targetWords.length;
      if (matchedWords === targetWords.length) {
        titleScore = 78;
        titleMatched = true;
      } else if (coverage >= 0.65 && matchedWords >= 2) {
        titleScore = Math.round(coverage * 60);
        titleMatched = true;
      } else if (matchedWords > 0) {
        titleScore = Math.round(coverage * 25);
      }
    }
  }

  // 3. Unrequested derivative/version/mashup noise guard
  // Replace underscores with spaces so "_cover_" / "_remix_" trigger \b word boundaries
  const candNoiseHaystack = decodedCandTitle.replace(/_/g, ' ');
  const targetNoiseHaystack = decodedTargetTitle.replace(/_/g, ' ');
  let noisePenalty = 0;
  let hasUnrequestedNoise = false;

  for (const { pattern } of DERIVATIVE_NOISE_PATTERNS) {
    if (pattern.test(candNoiseHaystack) && !pattern.test(targetNoiseHaystack)) {
      hasUnrequestedNoise = true;
      noisePenalty += 115;
      break;
    }
  }

  // Detect unrequested cross-song mashups like "Sahiba X Ten" or "Blinding Lights x Flashing Lights"
  const mashupCrossPattern = /\s+(?:x|vs\.?)\s+/i;
  if (
    !hasUnrequestedNoise &&
    mashupCrossPattern.test(decodedCandTitle) &&
    !mashupCrossPattern.test(decodedTargetTitle)
  ) {
    // Allow "Artist1 x Artist2 - Song" only when the "x" joins target artists
    const titleWithoutArtists = stripMatchedArtistsFromCandidateTitle(ct, targetArtists);
    const candPartsAroundX = decodedCandTitle.split(mashupCrossPattern);
    const xJoinsTargetArtists =
      candPartsAroundX.length >= 2 &&
      targetArtists.length >= 2 &&
      targetArtists.some((a) => normalizeComparableText(candPartsAroundX[0]).includes(a)) &&
      targetArtists.some((a) => normalizeComparableText(candPartsAroundX[1]).includes(a));
    if (!xJoinsTargetArtists && titleWithoutArtists !== ttClean) {
      hasUnrequestedNoise = true;
      noisePenalty += 120;
    }
  }

  // Penalize known karaoke / piano / fake cover channels when targetArtist doesn't contain them
  if (
    FAKE_COVER_ARTIST_PATTERN.test(decodedCandArtist) &&
    !FAKE_COVER_ARTIST_PATTERN.test(decodedTargetArtist)
  ) {
    hasUnrequestedNoise = true;
    noisePenalty += 120;
  }

  // Extra penalty if candidate title is loaded with unrelated words (e.g. a mega-mashup title)
  const candWords = ct.split(' ').filter((w) => w.length >= 2 || /[^\x00-\x7F]/.test(w));
  const artistWordCount = targetArtists.reduce((sum, a) => sum + a.split(' ').length, 0);
  if (
    titleMatched &&
    candWords.length > Math.max(targetWords.length + artistWordCount + 6, 10)
  ) {
    noisePenalty += 45;
  }

  const score = titleScore + artistScore - noisePenalty;
  const isReliableMatch =
    titleMatched &&
    (targetArtists.length === 0 || artistMatched) &&
    !hasUnrequestedNoise &&
    score >= 85;

  return {
    score,
    titleScore,
    artistScore,
    titleMatched,
    artistMatched,
    hasUnrequestedNoise,
    isReliableMatch,
  };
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
    lower.includes('cf-preview-media.sndcdn.com') ||
    lower.includes('dzcdn.net/stream/') ||
    lower.includes('cdns-preview') ||
    lower.includes('cdnt-preview')
  );
}

/**
 * Verifies a fetched audio buffer is real media bytes rather than an HTML
 * error page, JSON response, or raw M3U8 playlist text.
 */
export function isValidAudioBuffer(buf: Uint8Array | null | undefined): boolean {
  if (!buf || buf.byteLength < 8192) return false;
  // Inspect first 32 bytes for text responses (#EXTM3U, <!DOCTYPE, <html, {)
  let head = '';
  const len = Math.min(32, buf.byteLength);
  for (let i = 0; i < len; i++) {
    head += String.fromCharCode(buf[i]);
  }
  const trimmed = head.trimStart().toLowerCase();
  if (
    trimmed.startsWith('#extm3u') ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<?xml') ||
    trimmed.startsWith('{"')
  ) {
    return false;
  }
  return true;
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

  if (targetSec >= 60 && candidateSec > Math.max(targetSec * 1.75, targetSec + 180)) {
    return -240;
  }

  if (targetSec >= 90 && candidateSec > 35 && candidateSec < targetSec * 0.55) {
    return -110;
  }

  return 0;
}

export function scoreAudioCandidate(
  candidateTitle: string,
  candidateArtist: string,
  targetTitle: string,
  targetArtist: string
): number {
  return evaluateAudioCandidateMatch(
    candidateTitle,
    candidateArtist,
    targetTitle,
    targetArtist
  ).score;
}
