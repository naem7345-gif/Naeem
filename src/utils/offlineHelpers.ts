export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function guessAudioExtension(mimeType?: string, sourceUrl?: string): string {
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'm4a';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('webm')) return 'webm';
  if (mime.includes('wav')) return 'wav';

  const url = (sourceUrl || '').toLowerCase().split('?')[0];
  if (url.endsWith('.mp3')) return 'mp3';
  if (url.endsWith('.m4a') || url.endsWith('.mp4')) return 'm4a';
  if (url.endsWith('.aac')) return 'aac';
  if (url.endsWith('.ogg')) return 'ogg';
  if (url.endsWith('.webm')) return 'webm';

  return 'm4a';
}

export function sanitizeDownloadFilename(title: string, artist?: string, ext = 'm4a'): string {
  const raw = [title, artist].filter(Boolean).join(' - ').trim() || 'track';
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 96);
  const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'm4a';
  return `${cleaned || 'track'}.${safeExt}`;
}

export function buildDownloadSummary(
  items: Array<{ sizeBytes: number; duration: number }>
): {
  count: number;
  totalBytes: number;
  totalDurationSec: number;
  formattedSize: string;
} {
  let totalBytes = 0;
  let totalDurationSec = 0;
  for (const item of items) {
    if (Number.isFinite(item.sizeBytes) && item.sizeBytes > 0) {
      totalBytes += item.sizeBytes;
    }
    if (Number.isFinite(item.duration) && item.duration > 0) {
      totalDurationSec += item.duration;
    }
  }
  return {
    count: items.length,
    totalBytes,
    totalDurationSec,
    formattedSize: formatStorageBytes(totalBytes),
  };
}

export function sortOfflineTracks<T extends { downloadedAt: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0));
}
