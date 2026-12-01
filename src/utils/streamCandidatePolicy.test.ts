import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLIENT_CACHE_TTL_MS,
  canShortCircuitDirectStreamUrl,
  computeClientCandidateCacheTtlMs,
  hasFullLengthStreamCandidate,
  isCachedCandidateEntryUsable,
  isDeadLegacyStreamUrl,
  isIndirectStreamResolverUrl,
  orderAndFilterStreamCandidates,
  shouldSyncTrackCatalogDuration,
} from './streamCandidatePolicy';

test('isDeadLegacyStreamUrl and isIndirectStreamResolverUrl classify broken and wrapper URLs accurately', () => {
  assert.equal(
    isDeadLegacyStreamUrl('https://headphonix2.vercel.app/api/v1/track/123/stream'),
    true
  );
  assert.equal(isDeadLegacyStreamUrl('https://aac.saavncdn.com/track_320.mp4'), false);

  assert.equal(isIndirectStreamResolverUrl('/api/spotify/stream?id=abc&title=Test'), true);
  assert.equal(isIndirectStreamResolverUrl('/api/spotify/stream'), true);
  assert.equal(isIndirectStreamResolverUrl('/api/spotify/stream/gd?source=joox&id=1'), false);
  assert.equal(isIndirectStreamResolverUrl('/api/spotify/stream/sc?scId=99'), false);
  assert.equal(
    isIndirectStreamResolverUrl('/api/spotify/stream/proxy?url=https%3A%2F%2Fexample.com%2Fa.mp3'),
    false
  );
});

test('canShortCircuitDirectStreamUrl rejects 30s previews, dead hosts, and indirect wrappers for full tracks', () => {
  // Never short-circuit on 30-second preview URLs for normal songs or unknown-duration tracks
  assert.equal(
    canShortCircuitDirectStreamUrl('https://p.scdn.co/mp3-preview/abc123', 204),
    false
  );
  assert.equal(
    canShortCircuitDirectStreamUrl('https://audio-ssl.itunes.apple.com/itunes-assets/test.m4a', 210),
    false
  );
  assert.equal(
    canShortCircuitDirectStreamUrl(
      '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2Fclip.mp3',
      0
    ),
    false
  );

  // Never short-circuit on dead legacy origin or indirect 302 wrapper
  assert.equal(
    canShortCircuitDirectStreamUrl('https://headphonix2.vercel.app/api/v1/track/1/stream', 200),
    false
  );
  assert.equal(
    canShortCircuitDirectStreamUrl('/api/spotify/stream?id=abc&title=Levitating', 203),
    false
  );

  // Allow short-circuit on genuine full-length streams
  assert.equal(
    canShortCircuitDirectStreamUrl('/api/spotify/stream/gd?source=joox&id=123', 203),
    true
  );
  assert.equal(
    canShortCircuitDirectStreamUrl('/api/spotify/stream/sc?scId=553197411', 203),
    true
  );
  assert.equal(
    canShortCircuitDirectStreamUrl('https://aac.saavncdn.com/430/track_320.mp4', 240),
    true
  );

  // Allow preview short-circuit only for genuinely short interludes (< 60s)
  assert.equal(
    canShortCircuitDirectStreamUrl('https://p.scdn.co/mp3-preview/interlude', 38),
    true
  );
});

test('orderAndFilterStreamCandidates prioritizes full-length streams, drops dead URLs, and excludes indirect wrappers when concrete URLs exist', () => {
  const ordered = orderAndFilterStreamCandidates([
    'https://headphonix2.vercel.app/api/v1/track/1/stream',
    'https://p.scdn.co/mp3-preview/clip1',
    '/api/spotify/stream?id=track1&title=Song',
    '/api/spotify/stream/gd?source=joox&id=abc',
    'https://audio-ssl.itunes.apple.com/itunes-assets/clip2.m4a',
    '/api/spotify/stream/sc?scId=999',
    '/api/spotify/stream/gd?source=joox&id=abc', // duplicate
    '',
    null,
  ]);

  assert.deepEqual(ordered, [
    '/api/spotify/stream/gd?source=joox&id=abc',
    '/api/spotify/stream/sc?scId=999',
    'https://p.scdn.co/mp3-preview/clip1',
    'https://audio-ssl.itunes.apple.com/itunes-assets/clip2.m4a',
  ]);

  // Falls back to indirect wrapper only if no concrete URLs exist at all
  assert.deepEqual(
    orderAndFilterStreamCandidates([
      'https://headphonix2.vercel.app/api/v1/track/1/stream',
      '/api/spotify/stream?id=track1',
    ]),
    ['/api/spotify/stream?id=track1']
  );
});

test('computeClientCandidateCacheTtlMs assigns short TTL for previews and bounded TTL for signed full-length streams', () => {
  assert.equal(computeClientCandidateCacheTtlMs([]), 0);
  assert.equal(
    computeClientCandidateCacheTtlMs(['https://p.scdn.co/mp3-preview/clip']),
    CLIENT_CACHE_TTL_MS.previewOnly
  );
  assert.equal(
    computeClientCandidateCacheTtlMs([
      '/api/spotify/stream/gd?source=joox&id=abc',
      'https://p.scdn.co/mp3-preview/clip',
    ]),
    CLIENT_CACHE_TTL_MS.signedFullLength
  );
  assert.equal(
    computeClientCandidateCacheTtlMs(['https://aac.saavncdn.com/track_320.mp4']),
    CLIENT_CACHE_TTL_MS.stableFullLength
  );
  assert.equal(
    hasFullLengthStreamCandidate(['https://p.scdn.co/mp3-preview/clip']),
    false
  );
  assert.equal(
    hasFullLengthStreamCandidate(['/api/spotify/stream/sc?scId=42']),
    true
  );
});

test('isCachedCandidateEntryUsable enforces TTL expiry and requires full-length streams when requested for full songs', () => {
  const now = 1_000_000;
  const fullEntry = {
    urls: ['/api/spotify/stream/gd?source=joox&id=1', 'https://p.scdn.co/mp3-preview/1'],
    expiresAt: now + 60_000,
    hasFullLength: true,
  };
  const previewOnlyEntry = {
    urls: ['https://p.scdn.co/mp3-preview/1'],
    expiresAt: now + 60_000,
    hasFullLength: false,
  };
  const expiredFullEntry = {
    urls: ['/api/spotify/stream/sc?scId=1'],
    expiresAt: now - 1,
    hasFullLength: true,
  };

  assert.equal(isCachedCandidateEntryUsable(fullEntry, 210, true, now), true);
  assert.equal(isCachedCandidateEntryUsable(expiredFullEntry, 210, true, now), false);

  // Preview-only cache is rejected when full length is required on a >=60s song
  assert.equal(isCachedCandidateEntryUsable(previewOnlyEntry, 210, true, now), false);
  // Preview-only cache is usable when offline/relaxed or for genuine <60s interlude
  assert.equal(isCachedCandidateEntryUsable(previewOnlyEntry, 210, false, now), true);
  assert.equal(isCachedCandidateEntryUsable(previewOnlyEntry, 42, true, now), true);
});

test('shouldSyncTrackCatalogDuration prevents 30s previews and truncated full streams from corrupting catalog durations', () => {
  // 29s Spotify preview on a 204s track must NEVER overwrite catalog duration
  assert.equal(
    shouldSyncTrackCatalogDuration(29, 204, 'https://p.scdn.co/mp3-preview/abc'),
    false
  );
  // Half-fetched 90s full stream on a 260s track must NEVER overwrite catalog duration
  assert.equal(
    shouldSyncTrackCatalogDuration(90, 260, '/api/spotify/stream/gd?source=joox&id=1'),
    false
  );
  // Accurate full-length stream duration (206s vs 204s catalog) syncs cleanly
  assert.equal(
    shouldSyncTrackCatalogDuration(206, 204, '/api/spotify/stream/gd?source=joox&id=1'),
    true
  );
  // Unknown catalog duration (0) adopts real stream duration
  assert.equal(
    shouldSyncTrackCatalogDuration(215, 0, '/api/spotify/stream/sc?scId=123'),
    true
  );
});
