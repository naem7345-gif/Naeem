import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSearchTitle,
  normalizeRemoteStreamUrl,
  scoreAudioCandidate,
  dedupeStreamUrls,
  dedupePlayableUrls,
  isNonAudioMediaUrl,
  isPreviewStreamUrl,
  scoreStreamDurationMatch,
} from './streamHelpers';

test('cleanSearchTitle removes movie and feature parentheticals cleanly', () => {
  assert.equal(
    cleanSearchTitle('Kesariya (From "Brahmastra")'),
    'Kesariya'
  );
  assert.equal(
    cleanSearchTitle('Hong Kong (feat. Special Guest) [Explicit]'),
    'Hong Kong'
  );
  assert.equal(
    cleanSearchTitle('Tum Hi Ho'),
    'Tum Hi Ho'
  );
});

test('normalizeRemoteStreamUrl converts relative headphonix /api/track paths to absolute /api/v1 URLs', () => {
  assert.equal(
    normalizeRemoteStreamUrl('/api/track/trk-aRZbUYD7/stream'),
    'https://headphonix2.vercel.app/api/v1/track/trk-aRZbUYD7/stream'
  );
  assert.equal(
    normalizeRemoteStreamUrl('https://aac.saavncdn.com/430/test_320.mp4'),
    'https://aac.saavncdn.com/430/test_320.mp4'
  );
  assert.equal(normalizeRemoteStreamUrl(''), null);
});

test('scoreAudioCandidate ranks exact track+artist matches above remixes/karaoke and supports Unicode', () => {
  const exact = scoreAudioCandidate(
    'Tum Hi Ho',
    'Arijit Singh, Mithoon',
    'Tum Hi Ho',
    'Arijit Singh, Mithoon'
  );
  const karaoke = scoreAudioCandidate(
    'Tum Hi Ho (Karaoke Version)',
    'Karaoke Stars',
    'Tum Hi Ho',
    'Arijit Singh, Mithoon'
  );
  const cleanedMatch = scoreAudioCandidate(
    'Gehra Hua',
    'Shashwat Sachdev, Arijit Singh',
    'Gehra Hua (From "Dhurandhar")',
    'Shashwat Sachdev, Arijit Singh'
  );
  const unicodeMatch = scoreAudioCandidate(
    '季候風',
    'Faye Wong',
    '季候風',
    'Faye Wong'
  );

  assert.ok(exact > 100);
  assert.ok(cleanedMatch >= 100);
  assert.ok(karaoke < 30);
  assert.ok(unicodeMatch > 100);
});

test('dedupeStreamUrls filters invalid URLs and preserves unique HTTPS priority order', () => {
  assert.deepEqual(
    dedupeStreamUrls([
      null,
      '/api/track/relative',
      'https://aac.saavncdn.com/1.mp4',
      'https://p.scdn.co/mp3-preview/abc',
      'https://aac.saavncdn.com/1.mp4',
      '',
    ]),
    [
      'https://aac.saavncdn.com/1.mp4',
      'https://p.scdn.co/mp3-preview/abc',
    ]
  );
});

test('dedupePlayableUrls keeps /api/spotify stream proxy URLs alongside HTTPS URLs', () => {
  assert.deepEqual(
    dedupePlayableUrls([
      '/api/track/relative',
      '/api/spotify/stream/sc?scId=123',
      'https://aac.saavncdn.com/1.mp4',
      '/api/spotify/stream/sc?scId=123',
      '/api/spotify/stream/proxy?url=https%3A%2F%2Fexample.com%2Fa.mp3',
    ]),
    [
      '/api/spotify/stream/sc?scId=123',
      'https://aac.saavncdn.com/1.mp4',
      '/api/spotify/stream/proxy?url=https%3A%2F%2Fexample.com%2Fa.mp3',
    ]
  );
});

test('isNonAudioMediaUrl and isPreviewStreamUrl detect video previews and 30s snippets', () => {
  assert.equal(
    isNonAudioMediaUrl('https://video-ssl.itunes.apple.com/itunes-assets/Video126/v4/test.m4v'),
    true
  );
  assert.equal(isNonAudioMediaUrl('https://aac.saavncdn.com/430/test_320.mp4'), false);
  assert.equal(
    isPreviewStreamUrl('https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview221/v4/a.m4a'),
    true
  );
  assert.equal(isPreviewStreamUrl('https://p.scdn.co/mp3-preview/abc'), true);
  assert.equal(isPreviewStreamUrl('/api/spotify/stream/sc?scId=99'), false);
});

test('scoreStreamDurationMatch heavily penalizes 30s previews when full track expected and rewards close matches', () => {
  const fullMatch = scoreStreamDurationMatch(205, 207);
  const previewMismatch = scoreStreamDurationMatch(30, 207);
  const loopMismatch = scoreStreamDurationMatch(3600, 200);

  assert.ok(fullMatch >= 50);
  assert.ok(previewMismatch <= -200);
  assert.ok(loopMismatch <= -200);
});
