import { Track, DownloadedTrackEntry } from '../types/spotify';
import { getCachedTrackStreamCandidates, resolveTrackStreamCandidates } from './musicApi';
import {
  guessAudioExtension,
  sanitizeDownloadFilename,
  sortOfflineTracks,
} from '../utils/offlineHelpers';

import { inferTrackMetaFromFilename } from '../utils/offlineGuiHelpers';
import { DEFAULT_COVER_SVG } from './musicApi';

const DB_NAME = 'rhythma-offline-db';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

interface StoredOfflineRecord {
  id: string;
  track: Track;
  audioBlob: Blob;
  coverBlob?: Blob | null;
  mimeType: string;
  sizeBytes: number;
  downloadedAt: number;
  source?: 'download' | 'local';
}

const audioObjectUrlCache = new Map<string, string>();
const coverObjectUrlCache = new Map<string, string>();

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Offline storage is not supported in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open offline database.'));
  });
}

function getOrCreateObjectUrl(
  cache: Map<string, string>,
  id: string,
  blob?: Blob | null
): string | undefined {
  if (!blob || blob.size === 0) return undefined;
  const existing = cache.get(id);
  if (existing) return existing;
  const created = URL.createObjectURL(blob);
  cache.set(id, created);
  return created;
}

function revokeObjectUrls(id: string): void {
  const audioUrl = audioObjectUrlCache.get(id);
  if (audioUrl) {
    URL.revokeObjectURL(audioUrl);
    audioObjectUrlCache.delete(id);
  }
  const coverUrl = coverObjectUrlCache.get(id);
  if (coverUrl) {
    URL.revokeObjectURL(coverUrl);
    coverObjectUrlCache.delete(id);
  }
}

function toEntry(rec: StoredOfflineRecord): DownloadedTrackEntry {
  const offlineCoverUrl = getOrCreateObjectUrl(coverObjectUrlCache, rec.id, rec.coverBlob);
  getOrCreateObjectUrl(audioObjectUrlCache, rec.id, rec.audioBlob);

  return {
    id: rec.id,
    track: offlineCoverUrl
      ? {
          ...rec.track,
          coverUrl: offlineCoverUrl,
          fallbackCoverUrl: rec.track.fallbackCoverUrl || rec.track.coverUrl,
        }
      : rec.track,
    mimeType: rec.mimeType,
    sizeBytes: rec.sizeBytes,
    downloadedAt: rec.downloadedAt,
    offlineCoverUrl,
    source: rec.source || (rec.id.startsWith('local-') ? 'local' : 'download'),
  };
}

export async function listDownloadedTracks(): Promise<DownloadedTrackEntry[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise<DownloadedTrackEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const records = (req.result || []) as StoredOfflineRecord[];
        resolve(sortOfflineTracks(records.map(toEntry)));
      };
      req.onerror = () => reject(req.error || new Error('Failed to read offline downloads.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function getOfflineAudioUrl(trackId: string): Promise<string | null> {
  if (!trackId) return null;
  const cached = audioObjectUrlCache.get(trackId);
  if (cached) return cached;

  try {
    const db = await openOfflineDb();
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(trackId);
      req.onsuccess = () => {
        const rec = req.result as StoredOfflineRecord | undefined;
        if (rec?.audioBlob && rec.audioBlob.size > 0) {
          resolve(getOrCreateObjectUrl(audioObjectUrlCache, rec.id, rec.audioBlob) || null);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function getOfflineAudioBlob(trackId: string): Promise<{ blob: Blob; mimeType: string } | null> {
  if (!trackId) return null;
  try {
    const db = await openOfflineDb();
    return await new Promise<{ blob: Blob; mimeType: string } | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(trackId);
      req.onsuccess = () => {
        const rec = req.result as StoredOfflineRecord | undefined;
        if (rec?.audioBlob && rec.audioBlob.size > 0) {
          resolve({ blob: rec.audioBlob, mimeType: rec.mimeType || rec.audioBlob.type });
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

async function fetchCoverBlobForOffline(track: Track): Promise<Blob | null> {
  const src = track.coverUrl;
  if (!src || src.startsWith('data:') || src.startsWith('blob:')) return null;

  try {
    const proxyRes = await fetch(`/api/spotify/cover/proxy?url=${encodeURIComponent(src)}`);
    if (proxyRes.ok) {
      const blob = await proxyRes.blob();
      if (blob.size > 0 && blob.type.startsWith('image/')) return blob;
    }
  } catch {
    // fallback to direct fetch
  }

  try {
    const directRes = await fetch(src);
    if (directRes.ok) {
      const blob = await directRes.blob();
      if (blob.size > 0 && blob.type.startsWith('image/')) return blob;
    }
  } catch {
    // cover art optional
  }
  return null;
}

async function fetchAudioBlobWithProgress(
  url: string,
  onProgress?: (pct: number) => void
): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }

  const contentType = res.headers.get('content-type') || 'audio/mp4';
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    throw new Error('Invalid audio response received');
  }

  const totalHeader = res.headers.get('content-length');
  const totalBytes = totalHeader ? parseInt(totalHeader, 10) : 0;

  if (!res.body) {
    const blob = await res.blob();
    onProgress?.(100);
    return blob;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      if (totalBytes > 0) {
        onProgress?.(Math.min(98, Math.round((received / totalBytes) * 100)));
      } else {
        onProgress?.(Math.min(90, Math.max(15, Math.round((received / (3 * 1024 * 1024)) * 90))));
      }
    }
  }

  const blob = new Blob(chunks as BlobPart[], { type: contentType });
  if (blob.size < 1024) {
    throw new Error('Audio stream is empty or unavailable');
  }
  onProgress?.(100);
  return blob;
}

export async function downloadTrackForOffline(
  track: Track,
  onProgress?: (pct: number) => void
): Promise<DownloadedTrackEntry> {
  if (!track?.id) {
    throw new Error('Invalid track selected for download.');
  }

  onProgress?.(5);

  const cachedCandidates = getCachedTrackStreamCandidates(track.id, {
    expectedDurationSec: track.duration,
    allowPreviewOnly: false,
  });
  const candidates =
    cachedCandidates.length > 0
      ? cachedCandidates
      : await resolveTrackStreamCandidates(track).catch(() => []);

  const isEpisode =
    track.quality === 'Spotify Podcast' ||
    Boolean(track.streamUrl && track.streamUrl.includes('type=episode'));

  const params = new URLSearchParams({
    id: track.id,
    title: track.title || '',
    artist: track.artist || '',
  });
  if (typeof track.duration === 'number' && Number.isFinite(track.duration) && track.duration > 0) {
    params.set('duration', String(Math.round(track.duration)));
  }
  if (isEpisode) params.set('type', 'episode');
  if (track.fallbackStreamUrl && /^https?:\/\//i.test(track.fallbackStreamUrl)) {
    params.set('preview', track.fallbackStreamUrl);
  }
  if (
    candidates[0] &&
    (/^https:\/\//i.test(candidates[0]) ||
      candidates[0].startsWith('/api/spotify/stream/gd') ||
      candidates[0].startsWith('/api/spotify/stream/sc') ||
      candidates[0].startsWith('/api/spotify/stream/proxy'))
  ) {
    params.set('directUrl', candidates[0]);
  }

  const proxyDownloadUrl = `/api/spotify/stream/download?${params.toString()}`;

  const [audioBlob, coverBlob] = await Promise.all([
    fetchAudioBlobWithProgress(proxyDownloadUrl, onProgress),
    fetchCoverBlobForOffline(track),
  ]);

  const storedTrack: Track = {
    ...track,
    quality: track.quality || 'Offline Audio',
  };

  const record: StoredOfflineRecord = {
    id: track.id,
    track: storedTrack,
    audioBlob,
    coverBlob,
    mimeType: audioBlob.type || 'audio/mp4',
    sizeBytes: audioBlob.size,
    downloadedAt: Date.now(),
    source: 'download',
  };

  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error || new Error('Failed to save offline download.'));
    tx.oncomplete = () => db.close();
  });

  // Refresh object URLs cleanly
  revokeObjectUrls(record.id);
  return toEntry(record);
}

export async function removeDownloadedTrack(trackId: string): Promise<void> {
  revokeObjectUrls(trackId);
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(trackId);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Failed to remove offline track.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    // ignore storage errors on delete
  }
}

export async function clearDownloadedTracks(): Promise<void> {
  for (const id of Array.from(audioObjectUrlCache.keys())) {
    revokeObjectUrls(id);
  }
  for (const id of Array.from(coverObjectUrlCache.keys())) {
    revokeObjectUrls(id);
  }
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('Failed to clear offline downloads.'));
      tx.oncomplete = () => db.close();
    });
  } catch {
    // ignore storage errors on clear
  }
}

export async function exportDownloadedTrackToDevice(entry: DownloadedTrackEntry): Promise<void> {
  const stored = await getOfflineAudioBlob(entry.id);
  if (!stored) return;
  const ext = guessAudioExtension(stored.mimeType || entry.mimeType, entry.track.streamUrl);
  const filename = sanitizeDownloadFilename(entry.track.title, entry.track.artist, ext);
  const url = URL.createObjectURL(stored.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function readAudioDurationSec(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined') {
      resolve(180);
      return;
    }
    const url = URL.createObjectURL(file);
    const probe = new Audio();
    probe.preload = 'metadata';
    const done = (sec: number) => {
      URL.revokeObjectURL(url);
      probe.removeAttribute('src');
      resolve(sec);
    };
    const timer = window.setTimeout(() => done(180), 2500);
    probe.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(probe.duration) && probe.duration > 0 ? Math.round(probe.duration) : 180;
      done(dur);
    };
    probe.onerror = () => {
      window.clearTimeout(timer);
      done(180);
    };
    probe.src = url;
  });
}

export async function importLocalAudioFiles(
  files: FileList | File[]
): Promise<DownloadedTrackEntry[]> {
  const fileArray = Array.from(files).filter(
    (f) =>
      f.size > 0 &&
      (f.type.startsWith('audio/') ||
        /\.(mp3|m4a|wav|ogg|flac|aac|webm|opus)$/i.test(f.name))
  );
  if (fileArray.length === 0) return [];

  const db = await openOfflineDb();
  const importedEntries: DownloadedTrackEntry[] = [];

  try {
    for (let i = 0; i < fileArray.length; i += 1) {
      const file = fileArray[i];
      const duration = await readAudioDurationSec(file);
      const meta = inferTrackMetaFromFilename(file.name);
      const id = `local-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`;

      const track: Track = {
        id,
        title: meta.title,
        artist: meta.artist,
        album: 'Local Audio',
        coverUrl: DEFAULT_COVER_SVG,
        duration,
        quality: 'Local File',
      };

      const record: StoredOfflineRecord = {
        id,
        track,
        audioBlob: file,
        coverBlob: null,
        mimeType: file.type || 'audio/mpeg',
        sizeBytes: file.size,
        downloadedAt: Date.now() + i,
        source: 'local',
      };

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(record);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error || new Error('Failed to save local audio file.'));
      });

      importedEntries.push(toEntry(record));
    }
  } finally {
    db.close();
  }

  return sortOfflineTracks(importedEntries);
}

