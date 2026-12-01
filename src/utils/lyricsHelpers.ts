import type { LyricLine } from '../types/spotify.ts';

export interface LrclibRecord {
  id?: number;
  name?: string;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

/**
 * Cleans Spotify track titles and artist strings so lyrics providers (LRCLIB, lyrics.ovh)
 * match Bollywood soundtrack suffixes, featured artists, and remaster tags reliably.
 */
export function cleanLyricLookupQuery(
  rawTitle: string,
  rawArtist: string
): { cleanTitle: string; primaryArtist: string } {
  const cleanTitle = (rawTitle || '')
    .replace(/\((?:from|feat\.?|ft\.?|with|official|remaster|bonus|deluxe|version|vocals|slowed|sped up)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s*[-–—]\s*(?:from\s+["'“]?.*|remaster.*|radio\s+edit.*|version.*|vocals\s+only.*|original\s+motion\s+picture.*)$/i, '')
    .replace(/\s*\b(?:feat\.?|ft\.?)\s+.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const primaryArtist = (rawArtist || '')
    .split(/,|&|\bfeat\.?\b|\bft\.?\b|\bwith\b|\bx\b/i)[0]
    ?.replace(/\s+/g, ' ')
    .trim() || '';

  return {
    cleanTitle: cleanTitle || (rawTitle || '').trim(),
    primaryArtist,
  };
}

/**
 * Parses an LRC timestamp like "01:23.45", "1:05.500", or "02:10" into seconds.
 */
export function parseLrcTimestamp(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?$/);
  if (!m) return null;
  const mins = parseInt(m[1], 10);
  const secs = parseInt(m[2], 10);
  if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60) return null;

  let frac = 0;
  if (m[3]) {
    if (m[3].length === 1) frac = parseInt(m[3], 10) / 10;
    else if (m[3].length === 2) frac = parseInt(m[3], 10) / 100;
    else frac = parseInt(m[3], 10) / 1000;
  }

  return Number((mins * 60 + secs + frac).toFixed(2));
}

/**
 * Parses LRC-formatted synced lyrics into chronologically ordered LyricLine entries.
 * Supports multiple timestamps per line (e.g. repeated choruses) and skips metadata tags.
 */
export function parseSyncedLrc(lrcText: string | null | undefined): LyricLine[] {
  if (!lrcText || typeof lrcText !== 'string') return [];

  const parsed: LyricLine[] = [];
  const rawLines = lrcText.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Extract all [mm:ss.xx] tags on this line
    const tagMatches = Array.from(trimmed.matchAll(/\[(\d{1,3}:\d{2}(?:[.:]\d{1,3})?)\]/g));
    if (tagMatches.length === 0) continue;

    const text = trimmed
      .replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text) continue;

    for (const match of tagMatches) {
      const timeSec = parseLrcTimestamp(match[1]);
      if (timeSec !== null) {
        parsed.push({ timeSec, text });
      }
    }
  }

  parsed.sort((a, b) => a.timeSec - b.timeSec);
  return parsed;
}

/**
 * Normalizes plain-text lyrics into clean non-empty lines.
 */
export function parsePlainLyrics(plainText: string | null | undefined): string[] {
  if (!plainText || typeof plainText !== 'string') return [];
  return plainText
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0 && !/^\[(?:ar|ti|al|by|length|offset):/i.test(line));
}

function normalizeTokenText(input: string): string {
  return (input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeWordOverlap(a: string, b: string): number {
  const wordsA = new Set(normalizeTokenText(a).split(' ').filter((w) => w.length > 1));
  const wordsB = new Set(normalizeTokenText(b).split(' ').filter((w) => w.length > 1));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let hits = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) hits += 1;
  }
  return hits / Math.max(wordsA.size, wordsB.size);
}

/**
 * Selects the highest-confidence LRCLIB candidate, strongly preferring synced
 * lyrics and handling swapped title/artist metadata (common in phonk/indie tracks).
 */
export function selectBestLrclibMatch(
  records: readonly LrclibRecord[],
  targetTitle: string,
  targetArtist: string,
  targetDurationSec?: number
): LrclibRecord | null {
  if (!Array.isArray(records) || records.length === 0) return null;

  const { cleanTitle, primaryArtist } = cleanLyricLookupQuery(targetTitle, targetArtist);
  const normTargetTitle = normalizeTokenText(cleanTitle);
  const normTargetArtist = normalizeTokenText(primaryArtist);

  let best: LrclibRecord | null = null;
  let bestScore = -Infinity;

  for (const rec of records) {
    const hasSynced = Boolean(rec.syncedLyrics && rec.syncedLyrics.trim().length > 10);
    const hasPlain = Boolean(rec.plainLyrics && rec.plainLyrics.trim().length > 10);
    if (!hasSynced && !hasPlain) continue;

    const recTitle = rec.trackName || rec.name || '';
    const recArtist = rec.artistName || '';
    const normRecTitle = normalizeTokenText(recTitle);
    const normRecArtist = normalizeTokenText(recArtist);

    let score = 0;

    // Direct match
    const titleOverlap = computeWordOverlap(cleanTitle, recTitle);
    const artistOverlap = computeWordOverlap(primaryArtist, recArtist);
    // Swapped match (e.g. LRCLIB sometimes stores artist in trackName and vice versa)
    const swappedTitleOverlap = computeWordOverlap(cleanTitle, recArtist);
    const swappedArtistOverlap = computeWordOverlap(primaryArtist, recTitle);

    const directScore = titleOverlap * 120 + artistOverlap * 80;
    const swappedScore = swappedTitleOverlap * 95 + swappedArtistOverlap * 65;
    score += Math.max(directScore, swappedScore);

    if (normRecTitle && normRecTitle === normTargetTitle) score += 70;
    if (normTargetArtist && normRecArtist.includes(normTargetArtist)) score += 45;

    // Require at least some real lexical match so unrelated songs aren't returned
    if (score < 45) continue;

    if (hasSynced) score += 90;
    else if (hasPlain) score += 30;

    if (rec.instrumental) score -= 120;

    if (
      typeof targetDurationSec === 'number' &&
      targetDurationSec > 0 &&
      typeof rec.duration === 'number' &&
      rec.duration > 0
    ) {
      const diff = Math.abs(rec.duration - targetDurationSec);
      if (diff <= 4) score += 40;
      else if (diff <= 12) score += 20;
      else if (diff > 45) score -= 35;
    }

    if (score > bestScore) {
      bestScore = score;
      best = rec;
    }
  }

  return best;
}
