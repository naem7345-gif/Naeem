import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatStorageBytes,
  guessAudioExtension,
  sanitizeDownloadFilename,
  buildDownloadSummary,
  sortOfflineTracks,
} from './offlineHelpers';

test('formatStorageBytes formats bytes, KB, MB, and GB cleanly', () => {
  assert.equal(formatStorageBytes(0), '0 B');
  assert.equal(formatStorageBytes(-10), '0 B');
  assert.equal(formatStorageBytes(512), '512 B');
  assert.equal(formatStorageBytes(2048), '2 KB');
  assert.equal(formatStorageBytes(3.5 * 1024 * 1024), '3.5 MB');
  assert.equal(formatStorageBytes(1.25 * 1024 * 1024 * 1024), '1.25 GB');
});

test('guessAudioExtension detects mp3, m4a, ogg, webm from MIME or URL', () => {
  assert.equal(guessAudioExtension('audio/mpeg'), 'mp3');
  assert.equal(guessAudioExtension('audio/mp4'), 'm4a');
  assert.equal(guessAudioExtension('audio/ogg'), 'ogg');
  assert.equal(guessAudioExtension('', 'https://cdn.example.com/song.mp3?token=1'), 'mp3');
  assert.equal(guessAudioExtension('', 'https://cdn.example.com/song.mp4'), 'm4a');
});

test('sanitizeDownloadFilename strips unsafe path characters and appends extension', () => {
  assert.equal(
    sanitizeDownloadFilename('Tum Hi Ho: Live / 2025?', 'Arijit Singh', 'mp3'),
    'Tum Hi Ho Live 2025 - Arijit Singh.mp3'
  );
  assert.equal(sanitizeDownloadFilename('', '', 'm4a'), 'track.m4a');
});

test('buildDownloadSummary computes total count, size, and duration', () => {
  const summary = buildDownloadSummary([
    { sizeBytes: 2 * 1024 * 1024, duration: 210 },
    { sizeBytes: 1.5 * 1024 * 1024, duration: 180 },
  ]);
  assert.equal(summary.count, 2);
  assert.equal(summary.totalDurationSec, 390);
  assert.equal(summary.formattedSize, '3.5 MB');
});

test('sortOfflineTracks sorts most recently downloaded first', () => {
  const sorted = sortOfflineTracks([
    { id: 'old', downloadedAt: 100 },
    { id: 'newest', downloadedAt: 300 },
    { id: 'mid', downloadedAt: 200 },
  ]);
  assert.deepEqual(
    sorted.map((x) => x.id),
    ['newest', 'mid', 'old']
  );
});
