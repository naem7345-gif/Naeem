export interface ParsedByteRange {
  start: number;
  end: number | null;
  isSuffix: boolean;
}

/**
 * Parses an HTTP Range header (e.g. "bytes=0-", "bytes=0-65535", "bytes=-512").
 */
export function parseByteRangeHeader(rangeHeader: string | undefined | null): ParsedByteRange | null {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const match = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!match) return null;

  const rawStart = match[1];
  const rawEnd = match[2];
  if (!rawStart && !rawEnd) return null;

  if (!rawStart && rawEnd) {
    const suffixLen = parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) return null;
    return { start: suffixLen, end: null, isSuffix: true };
  }

  const start = parseInt(rawStart, 10);
  if (!Number.isFinite(start) || start < 0) return null;

  if (!rawEnd) {
    return { start, end: null, isSuffix: false };
  }

  const end = parseInt(rawEnd, 10);
  if (!Number.isFinite(end) || end < start) return null;

  return { start, end, isSuffix: false };
}

/**
 * Always returns false for HLS streams so the server assembles the full audio
 * track in RAM (~350-600ms with 16 parallel workers) and serves it with exact
 * Content-Length + 206 Partial Content. Streaming HLS chunked without
 * Content-Length causes browsers to misread track duration (19s/21s/29s),
 * drop trailing segments, or break seeking on both MP4 and MP3 HLS streams.
 */
export function shouldStreamHlsIncrementally(
  _rangeHeader: string | undefined | null,
  _contentType?: string | null
): boolean {
  return false;
}

/**
 * Detects SoundCloud preview-only transcoding URLs (e.g. .../preview/hls or
 * .../preview/progressive) which only contain 20-30s mid-song snippets.
 */
export function isSoundCloudPreviewTranscodingUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  return /\/preview\/(hls|progressive)\b/i.test(url.trim());
}

/**
 * Sums all #EXTINF durations from an HLS m3u8 media playlist so snipped
 * 19s-30s playlists can be rejected before streaming when a full track is expected.
 */
export function sumHlsPlaylistDurationSec(m3u8Text: string | null | undefined): number {
  if (!m3u8Text || typeof m3u8Text !== 'string') return 0;
  let total = 0;
  const matches = m3u8Text.matchAll(/#EXTINF:([0-9]+(?:\.[0-9]+)?)/gi);
  for (const m of matches) {
    const val = parseFloat(m[1]);
    if (Number.isFinite(val) && val > 0) {
      total += val;
    }
  }
  return total;
}

/**
 * If the client requested a bounded byte range starting at 0 (e.g. "bytes=0-65535" for prefetch),
 * returns the inclusive end byte offset so the server can flush early while continuing background caching.
 */
export function getBoundedRangeEndFromZero(rangeHeader: string | undefined | null): number | null {
  const parsed = parseByteRangeHeader(rangeHeader);
  if (!parsed || parsed.isSuffix || parsed.start !== 0 || parsed.end === null) {
    return null;
  }
  return parsed.end;
}

/**
 * Computes the optimal byte chunk to emit from an incoming segment when honoring an optional
 * inclusive byte limit (e.g. for bounded prefetch probes).
 */
export function sliceSegmentForByteLimit(
  segment: Uint8Array,
  bytesSentSoFar: number,
  maxBytesToSend: number | null
): { chunk: Uint8Array; reachedLimit: boolean } {
  if (maxBytesToSend === null) {
    return { chunk: segment, reachedLimit: false };
  }
  const remaining = maxBytesToSend - bytesSentSoFar;
  if (remaining <= 0) {
    return { chunk: segment.subarray(0, 0), reachedLimit: true };
  }
  if (segment.byteLength >= remaining) {
    return { chunk: segment.subarray(0, remaining), reachedLimit: true };
  }
  return { chunk: segment, reachedLimit: false };
}
