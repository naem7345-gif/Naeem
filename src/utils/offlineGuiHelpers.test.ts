import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  inferTrackMetaFromFilename,
  isLocalFileEntry,
  filterOfflineEntries,
  buildOfflineSearchResults,
  getOfflineStatusSummary,
} from './offlineGuiHelpers.ts';
import type { DownloadedTrackEntry } from '../types/spotify.ts';

function makeEntry(
  id: string,
  title: string,
  artist: string,
  source: 'download' | 'local' = 'download'
): DownloadedTrackEntry {
  return {
    id,
    track: {
      id,
      title,
      artist,
      album: source === 'local' ? 'Local Library' : 'Single',
      coverUrl: '',
      duration: 180,
      quality: source === 'local' ? 'Local File' : 'Offline Audio',
    },
    mimeType: 'audio/mpeg',
    sizeBytes: 2_400_000,
    downloadedAt: 1_700_000_000_000,
    source,
  };
}

describe('offlineGuiHelpers', () => {
  it('infers artist and title cleanly from local audio filenames', () => {
    assert.deepEqual(inferTrackMetaFromFilename('01 - Arijit Singh - Tum Hi Ho.mp3'), {
      artist: 'Arijit Singh',
      title: 'Tum Hi Ho',
    });
    assert.deepEqual(inferTrackMetaFromFilename('my_chill_beat_2025.wav'), {
      artist: 'Local Audio',
      title: 'my chill beat 2025',
    });
    assert.deepEqual(inferTrackMetaFromFilename('.mp3'), {
      artist: 'Local Audio',
      title: 'Untitled Audio',
    });
  });

  it('distinguishes downloaded tracks from imported local files and filters by query', () => {
    const entries = [
      makeEntry('track-1', 'Kesariya', 'Arijit Singh', 'download'),
      makeEntry('local-2', 'Midnight Phonk', 'DJ Local', 'local'),
    ];

    assert.equal(isLocalFileEntry(entries[0]), false);
    assert.equal(isLocalFileEntry(entries[1]), true);

    assert.equal(filterOfflineEntries(entries, '', 'all').length, 2);
    assert.equal(filterOfflineEntries(entries, '', 'downloaded').length, 1);
    assert.equal(filterOfflineEntries(entries, '', 'local').length, 1);
    assert.equal(filterOfflineEntries(entries, 'phonk', 'all')[0].id, 'local-2');
    assert.equal(filterOfflineEntries(entries, 'arijit', 'local').length, 0);
  });

  it('searches across offline entries and cached catalog without network', () => {
    const entries = [makeEntry('local-1', 'Offline Breeze', 'Local Artist', 'local')];
    const results = buildOfflineSearchResults('breeze', entries, {
      tracks: [
        {
          id: 'cat-1',
          title: 'Kesariya',
          artist: 'Arijit Singh',
          album: 'Brahmastra',
          coverUrl: '',
          duration: 210,
        },
      ],
      artists: [],
      albums: [],
      playlists: [],
    });

    assert.equal(results.tracks.length, 1);
    assert.equal(results.tracks[0].title, 'Offline Breeze');
  });

  it('computes offline status summary accurately for disconnected, manual, and online states', () => {
    const disc = getOfflineStatusSummary(false, false, 3);
    assert.equal(disc.isOfflineMode, true);
    assert.equal(disc.reason, 'disconnected');

    const manual = getOfflineStatusSummary(true, true, 0);
    assert.equal(manual.isOfflineMode, true);
    assert.equal(manual.reason, 'manual');

    const online = getOfflineStatusSummary(true, false, 5);
    assert.equal(online.isOfflineMode, false);
    assert.equal(online.reason, 'online');
  });
});
