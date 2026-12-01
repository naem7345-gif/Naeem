import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyStreamProvider,
  computeStreamBundleCacheTtlMs,
  extractSpotifyPreviewUrlFromHtml,
  isOfficialSpotifyAudioUrl,
  selectDiverseStreamCandidates,
  shouldFastReturnWithSpotifyPreview,
} from './streamFastStartHelpers';

test('selectDiverseStreamCandidates keeps full tracks first and prevents Deezer duplicates from crowding out Spotify p.scdn.co and iTunes', () => {
  const ranked = [
    { url: '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2F1.mp3', score: 95, isFullLength: false },
    { url: '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2F2.mp3', score: 94, isFullLength: false },
    { url: '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2F3.mp3', score: 93, isFullLength: false },
    { url: '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2F4.mp3', score: 92, isFullLength: false },
    { url: 'https://p.scdn.co/mp3-preview/51c08d92815cce4ac2de94a7335a430b81234624', score: 120, isFullLength: false },
    { url: 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/test.m4a', score: 85, isFullLength: false },
    { url: 'https://aac.saavncdn.com/123/full_320.mp4', score: 350, isFullLength: true },
  ];

  const selected = selectDiverseStreamCandidates(ranked, 5);
  assert.deepEqual(selected, [
    'https://aac.saavncdn.com/123/full_320.mp4',
    'https://p.scdn.co/mp3-preview/51c08d92815cce4ac2de94a7335a430b81234624',
    '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2F1.mp3',
    'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/test.m4a',
  ]);
});

test('selectDiverseStreamCandidates orders official Spotify CDN ahead of Deezer and iTunes when no full track exists', () => {
  const ranked = [
    { url: '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2F1.mp3', score: 35, isFullLength: false },
    { url: 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/test.m4a', score: 45, isFullLength: false },
    { url: 'https://p.scdn.co/mp3-preview/51c08d92815cce4ac2de94a7335a430b81234624', score: 80, isFullLength: false },
  ];

  const selected = selectDiverseStreamCandidates(ranked, 4);
  assert.equal(selected[0], 'https://p.scdn.co/mp3-preview/51c08d92815cce4ac2de94a7335a430b81234624');
  assert.equal(selected[1], 'https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview211/test.m4a');
  assert.equal(selected[2], '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2F1.mp3');
});

test('extractSpotifyPreviewUrlFromHtml extracts official p.scdn.co audio URLs cleanly', () => {
  const html = '<meta property="og:audio" content="https://p.scdn.co/mp3-preview/51c08d92815cce4ac2de94a7335a430b81234624" />';
  assert.equal(
    extractSpotifyPreviewUrlFromHtml(html),
    'https://p.scdn.co/mp3-preview/51c08d92815cce4ac2de94a7335a430b81234624'
  );
  assert.equal(extractSpotifyPreviewUrlFromHtml('<html>no audio</html>'), null);
});

test('shouldFastReturnWithSpotifyPreview detects official Spotify CDN preview URLs', () => {
  assert.equal(
    shouldFastReturnWithSpotifyPreview([
      { url: 'https://p.scdn.co/mp3-preview/51c08d92815cce4ac2de94a7335a430b81234624', score: 80, isFullLength: false },
    ]),
    true
  );
  assert.equal(
    shouldFastReturnWithSpotifyPreview([
      { url: 'https://audio-ssl.itunes.apple.com/test.m4a', score: 40, isFullLength: false },
    ]),
    false
  );
  assert.equal(isOfficialSpotifyAudioUrl('https://evil.com/p.scdn.co/mp3-preview/abc'), false);
});

test('computeStreamBundleCacheTtlMs uses short 5-minute TTL for signed Deezer URLs and 30-minute TTL for stable CDNs', () => {
  assert.equal(
    computeStreamBundleCacheTtlMs([
      '/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2Fa.mp3%3Fhdnea%3Dexp%3D123',
    ]),
    5 * 60 * 1000
  );
  assert.equal(
    computeStreamBundleCacheTtlMs([
      'https://p.scdn.co/mp3-preview/51c08d92815cce4ac2de94a7335a430b81234624',
      'https://aac.saavncdn.com/123/full.mp4',
    ]),
    30 * 60 * 1000
  );
});

test('classifyStreamProvider identifies all supported audio providers', () => {
  assert.equal(classifyStreamProvider('https://p.scdn.co/mp3-preview/abc'), 'spotify-cdn');
  assert.equal(classifyStreamProvider('https://aac.saavncdn.com/abc.mp4'), 'saavn');
  assert.equal(classifyStreamProvider('/api/spotify/stream/gd?source=joox&id=123'), 'gdstudio');
  assert.equal(classifyStreamProvider('/api/spotify/stream/sc?scId=123'), 'soundcloud');
  assert.equal(classifyStreamProvider('https://audio-ssl.itunes.apple.com/a.m4a'), 'itunes');
  assert.equal(classifyStreamProvider('/api/spotify/stream/proxy?url=https%3A%2F%2Fcdnt-preview.dzcdn.net%2F1.mp3'), 'deezer');
});
